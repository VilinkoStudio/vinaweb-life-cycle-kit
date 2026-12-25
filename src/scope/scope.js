// 职责：副作用作用域

import { handleError } from '../core/errors.js';
import { managedSetTimeout, managedSetInterval } from './timers.js';
import { addManagedListener } from './listeners.js';
import { managedFetch } from './requests.js';

function abortError(reason) {
  const message = 'The operation was aborted.';
  if (typeof DOMException === 'function') return new DOMException(message, 'AbortError');
  const err = new Error(message);
  err.name = 'AbortError';
  if (reason !== undefined) err.reason = reason;
  return err;
}

/**
 * 创建一个副作用作用域。
 * @param {object} lc 生命周期实例
 * @param {object|null} [parent=null] 父 scope
 * @returns {object} Scope
 */
export function createScope(lc, parent = null) {
  let disposed = false;
  const controller = new AbortController();
  const cleanups = [];
  const children = [];

  function onCleanup(fn) {
    if (typeof fn !== 'function') return () => {};
    if (disposed) {
      try {
        fn();
      } catch (err) {
        handleError(err, { type: 'cleanup', lc });
      }
      return () => {};
    }
    cleanups.push(fn);
    return () => {
      const index = cleanups.indexOf(fn);
      if (index >= 0) cleanups.splice(index, 1);
    };
  }

  const scope = {
    _lc: lc,
    parent,

    get signal() {
      return controller.signal;
    },

    get disposed() {
      return disposed;
    },

    onCleanup,

    setTimeout(fn, ms, ...args) {
      return managedSetTimeout(scope, fn, ms, ...args);
    },

    setInterval(fn, ms, ...args) {
      return managedSetInterval(scope, fn, ms, ...args);
    },

    addEventListener(target, type, fn, options) {
      addManagedListener(scope, target, type, fn, options);
    },

    fetch(url, options) {
      return managedFetch(scope, url, options);
    },

    requestIdleCallback(fn, options = {}) {
      const run = (deadline) => {
        try {
          fn(deadline);
        } catch (err) {
          handleError(err, { type: 'idle', lc });
        }
      };
      const ric =
        typeof globalThis.requestIdleCallback === 'function'
          ? globalThis.requestIdleCallback.bind(globalThis)
          : typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function'
            ? window.requestIdleCallback.bind(window)
            : null;
      if (ric) {
        const id = ric(run, options);
        onCleanup(() => {
          if (typeof globalThis.cancelIdleCallback === 'function') {
            globalThis.cancelIdleCallback(id);
          } else if (
            typeof window !== 'undefined' &&
            typeof window.cancelIdleCallback === 'function'
          ) {
            window.cancelIdleCallback(id);
          }
        });
        return id;
      }
      const id = globalThis.setTimeout(
        () => run({ didTimeout: true, timeRemaining: () => 0 }),
        options?.timeout ?? 1,
      );
      onCleanup(() => globalThis.clearTimeout(id));
      return id;
    },

    postTask(fn, priority = 'user-visible') {
      const scheduler =
        globalThis.scheduler ?? (typeof window !== 'undefined' ? window.scheduler : undefined);
      if (scheduler && typeof scheduler.postTask === 'function') {
        return scheduler.postTask(fn, { priority, signal: controller.signal });
      }
      // 回退实现与原生 scheduler.postTask 语义对齐：
      // 1) 尊重 signal，取消未执行任务并以 AbortError 拒绝；
      // 2) 统一使用宏任务（background 可用时走 idle 回调），
      //    避免 user-blocking 用微任务导致与原生 task 级调度顺序不一致。
      return new Promise((resolve, reject) => {
        const signal = controller.signal;
        if (signal.aborted) {
          reject(abortError(signal.reason));
          return;
        }
        let settled = false;
        let cancel = () => {};
        const cleanup = () => signal.removeEventListener('abort', onAbort);
        const onAbort = () => {
          if (settled) return;
          settled = true;
          cancel();
          cleanup();
          reject(abortError(signal.reason));
        };
        const run = () => {
          if (settled) return;
          settled = true;
          cleanup();
          try {
            resolve(fn());
          } catch (err) {
            reject(err);
          }
        };
        const ric =
          priority === 'background'
            ? typeof globalThis.requestIdleCallback === 'function'
              ? globalThis.requestIdleCallback.bind(globalThis)
              : typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function'
                ? window.requestIdleCallback.bind(window)
                : null
            : null;
        if (ric) {
          const id = ric(run, { timeout: 100 });
          cancel = () => {
            const cic =
              typeof globalThis.cancelIdleCallback === 'function'
                ? globalThis.cancelIdleCallback.bind(globalThis)
                : typeof window !== 'undefined' && typeof window.cancelIdleCallback === 'function'
                  ? window.cancelIdleCallback.bind(window)
                  : null;
            if (cic) cic(id);
          };
        } else {
          const id = globalThis.setTimeout(run, 0);
          cancel = () => globalThis.clearTimeout(id);
        }
        signal.addEventListener('abort', onAbort, { once: true });
      });
    },

    createChild() {
      const child = createScope(lc, scope);
      if (disposed) {
        child.dispose();
      } else {
        children.push(child);
      }
      return child;
    },

    /** 从父 scope 的 children 列表移除自身，避免已释放的子 scope 被父级长期强引用。 */
    detach() {
      if (parent && typeof parent.removeChild === 'function') {
        parent.removeChild(scope);
      }
    },

    removeChild(child) {
      const index = children.indexOf(child);
      if (index >= 0) children.splice(index, 1);
    },

    /**
     * 释放作用域资源。即使某个子作用域或清理项抛错也会继续清理其余资源，
     * 但会把所有清理错误汇总返回（空数组表示全部成功），避免异常被静默掩盖；
     * 子作用域的错误已由其自身上报，父作用域仅收集不重复上报。
     * @returns {unknown[]} 清理过程中发生的错误列表
     */
    dispose() {
      if (disposed) return [];
      disposed = true;
      const errors = [];
      for (const child of children) {
        try {
          const childErrors = child.dispose();
          if (Array.isArray(childErrors)) errors.push(...childErrors);
        } catch (err) {
          errors.push(err);
          handleError(err, { type: 'cleanup', lc });
        }
      }
      children.length = 0;
      try {
        controller.abort();
      } catch (err) {
        errors.push(err);
        handleError(err, { type: 'cleanup', lc });
      }
      const list = cleanups.slice().reverse();
      cleanups.length = 0;
      for (const fn of list) {
        try {
          fn();
        } catch (err) {
          errors.push(err);
          handleError(err, { type: 'cleanup', lc });
        }
      }
      return errors;
    },
  };

  return scope;
}
