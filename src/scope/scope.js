// 职责：副作用作用域

import { handleError } from '../core/errors.js';
import { managedSetTimeout, managedSetInterval } from './timers.js';
import { addManagedListener } from './listeners.js';
import { managedFetch } from './requests.js';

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

    setTimeout(fn, ms) {
      return managedSetTimeout(scope, fn, ms);
    },

    setInterval(fn, ms) {
      return managedSetInterval(scope, fn, ms);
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
      return new Promise((resolve, reject) => {
        const run = () => {
          try {
            resolve(fn());
          } catch (err) {
            reject(err);
          }
        };
        if (priority === 'user-blocking') queueMicrotask(run);
        else if (priority === 'background') globalThis.setTimeout(run, 0);
        else Promise.resolve().then(run);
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

    dispose() {
      if (disposed) return;
      disposed = true;
      for (const child of children) {
        try {
          child.dispose();
        } catch (err) {
          handleError(err, { type: 'cleanup', lc });
        }
      }
      children.length = 0;
      try {
        controller.abort();
      } catch (err) {
        handleError(err, { type: 'cleanup', lc });
      }
      const list = cleanups.slice().reverse();
      cleanups.length = 0;
      for (const fn of list) {
        try {
          fn();
        } catch (err) {
          handleError(err, { type: 'cleanup', lc });
        }
      }
    },
  };

  return scope;
}
