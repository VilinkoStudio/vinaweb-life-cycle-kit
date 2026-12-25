// 职责：hook 调度

import {
  getHookKind,
  getHookTimeout,
} from './hook-kind.js';
import { sortHooks as sortHooksByOrder, directionFor } from './order.js';
import { shouldRunOnce, unmarkOnce } from './once.js';
import { handleError } from './errors.js';
import { emitMetric } from './metrics.js';
import { createLogger } from './logger.js';
import { withTimeout, runSeries } from '../runtime/async-hook.js';
import { emitBridgeEvent } from '../api/events.js';
import {
  ELEMENT_ONLY,
  DEFERRED_PENDING,
  ON_DEFERRED_SETTLED,
} from './symbols.js';
import { getInternals } from './internals.js';

/**
 * 静态判断函数是否为原生 async 函数。
 * 仅作提示用途，不依赖源码文本（转译/bind/Proxy 会破坏函数 toString 与 constructor），
 * 调度期以调用结果是否 thenable（isPromise）为准，从而可靠覆盖所有异步形态。
 * @param {*} fn 目标
 * @returns {boolean} 是否原生 async 函数
 */
export function isAsyncFunction(fn) {
  if (typeof fn !== 'function') return false;
  try {
    if (Object.prototype.toString.call(fn) === '[object AsyncFunction]') return true;
  } catch {
    // 某些宿主对象不可读取，忽略
  }
  const ctor = fn.constructor;
  return typeof ctor === 'function' && ctor.name === 'AsyncFunction';
}

/**
 * 判断值是否 thenable。
 * @param {*} value 值
 * @returns {boolean} 是否 Promise-like
 */
export function isPromise(value) {
  return (
    value !== null &&
    (typeof value === 'object' || typeof value === 'function') &&
    typeof value.then === 'function'
  );
}

/**
 * 创建调度器。
 * @param {object} registry hook 注册表
 * @param {object} [options] 选项
 * @returns {{ run: Function, runSync: Function, sortHooks: Function, runAsync: Function }} 调度器
 */
export function createScheduler(registry, options = {}) {
  const lc = options.lc ?? null;
  const instanceOptions = lc?.options ?? options;
  const logger =
    options.logger && typeof options.logger.warn === 'function'
      ? options.logger
      : createLogger(instanceOptions);
  // 实例级隔离状态：自定义 hook 类型表与 once 标记表
  const internals = getInternals(lc);
  const hookKinds = options.hookKinds ?? internals?.hookKinds ?? null;
  const onceStore = options.onceStore ?? internals?.onceStore ?? null;

  function now() {
    return globalThis.performance?.now?.() ?? Date.now();
  }

  function timeoutFor(type) {
    return getHookTimeout(type, hookKinds) ?? instanceOptions.hookTimeout ?? 3000;
  }

  function collect(type, context) {
    const hooks = registry.get(type).filter((hook) => {
      const bound = hook.options?._element;
      if (context?.[ELEMENT_ONLY]) {
        return bound !== undefined && bound !== null && bound === context.el;
      }
      if (bound !== undefined && bound !== null) {
        return context?.el === bound;
      }
      return true;
    });
    return sortHooksByOrder(hooks, directionFor(type));
  }

  function onceKeyFor(hook, context) {
    const el = context?.el;
    return el !== null && el !== undefined &&
      (typeof el === 'object' || typeof el === 'function')
      ? el
      : hook;
  }

  function allowOnce(hook, context) {
    if (!hook.options?.once) return true;
    return shouldRunOnce(onceKeyFor(hook, context), hook.id, onceStore);
  }

  function releaseOnce(hook, context) {
    if (!hook.options?.once) return;
    // once hook 失败或超时时撤销标记，允许后续重试，避免一次失败永久失效
    unmarkOnce(onceKeyFor(hook, context), hook.id, onceStore);
  }

  function report(hook, context, err) {
    handleError(err, {
      type: hook.type,
      hookId: hook.id,
      element: context?.el,
      meta: context?.meta,
      fatal: !!hook.options?.fatal,
      lc,
      options: lc ? undefined : instanceOptions,
    });
  }

  function metric(hook, start, end, status = 'complete') {
    emitMetric({
      type: hook.type,
      hookId: hook.id,
      cost: end - start,
      start,
      end,
      status,
      lc,
      options: lc ? undefined : instanceOptions,
    });
  }

  function createHookContext(context) {
    const controller = new AbortController();
    const cleanups = [];
    let finished = false;

    function runCleanups() {
      const list = cleanups.splice(0).reverse();
      for (const fn of list) {
        try {
          fn();
        } catch (err) {
          handleError(err, { type: 'cleanup', lc });
        }
      }
    }

    function finish(reason) {
      if (finished) return;
      finished = true;
      try {
        controller.abort(reason);
      } catch {
        controller.abort();
      }
      runCleanups();
    }

    function onCleanup(fn) {
      if (typeof fn !== 'function') return () => {};
      if (finished) {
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

    const hookContext = { ...context, signal: controller.signal, onCleanup };
    return { controller, hookContext, finish };
  }

  function runSync(type, context = {}) {
    const hooks = collect(type, context);
    const results = [];
    if (!hooks.length) emitBridgeEvent(lc, type, context);
    for (const hook of hooks) {
      if (!allowOnce(hook, context)) continue;
      const start = now();
      const { hookContext, finish } = createHookContext(context);
      let result;
      let failed = false;
      try {
        result = hook.fn(hookContext);
      } catch (err) {
        failed = true;
        finish('error');
        report(hook, hookContext, err);
      }
      if (isPromise(result)) {
        // 允许 sync hook 执行异步逻辑；同步部分立即执行，Promise settle 后再收敛
        // signal、清理、指标与桥接事件，与 runDeferred 的异步 hook 事件时序保持一致。
        // 指标必须等 Promise settle 后按真实耗时打点，否则异步 hook 会误报 cost≈0/complete。
        // 返回值仅包含同步结果，异步结果通过 onMetric / 桥接事件传递。
        Promise.resolve(result).then(
          () => {
            finish('complete');
            metric(hook, start, now(), 'complete');
            emitBridgeEvent(lc, type, context);
          },
          (err) => {
            finish('error');
            releaseOnce(hook, context);
            report(hook, hookContext, err);
            metric(hook, start, now(), 'error');
            emitBridgeEvent(lc, type, context);
          },
        );
      } else {
        const end = now();
        metric(hook, start, end, failed ? 'error' : 'complete');
        if (failed) {
          releaseOnce(hook, context);
        } else {
          finish('complete');
          results.push(result);
        }
        emitBridgeEvent(lc, type, context);
      }
    }
    return results;
  }

  function runDeferred(type, context = {}) {
    const hooks = collect(type, context);
    const results = [];
    const tail = [];
    const timeout = timeoutFor(type);

    if (!hooks.length) {
      emitBridgeEvent(lc, type, context);
      return results;
    }

    for (const hook of hooks) {
      if (!allowOnce(hook, context)) continue;
      const start = now();
      const { hookContext, finish } = createHookContext(context);
      let result;
      let failed = false;
      try {
        result = hook.fn(hookContext);
      } catch (err) {
        failed = true;
        finish('error');
        report(hook, hookContext, err);
      }
      if (isPromise(result)) {
        tail.push({ hook, start, promise: result, finish, timedOut: false });
      } else {
        if (failed) releaseOnce(hook, context);
        else finish('complete');
        const end = now();
        metric(hook, start, end, failed ? 'error' : 'complete');
        if (!failed) results.push(result);
        emitBridgeEvent(lc, type, context);
      }
    }

    if (tail.length) {
      try {
        context[DEFERRED_PENDING] = tail.length;
      } catch {
      }
      queueMicrotask(() => {
        Promise.allSettled(
          tail.map((entry) =>
            withTimeout(entry.promise, timeout, () => {
              entry.timedOut = true;
              entry.finish('timeout');
              logger.warn(`hook "${type}" 超时（${timeout}ms）`, {
                type,
                hookId: entry.hook.id,
              });
            }),
          ),
        ).then((settled) => {
          settled.forEach((outcome, index) => {
            const entry = tail[index];
            const end = now();
            const status = entry.timedOut
              ? 'timeout'
              : outcome.status === 'rejected'
                ? 'error'
                : 'complete';
            entry.finish(status);
            if (status !== 'complete') releaseOnce(entry.hook, context);
            if (outcome.status === 'rejected') {
              report(entry.hook, context, outcome.reason);
            }
            metric(entry.hook, entry.start, end, status);
            emitBridgeEvent(lc, type, context);
          });
          if (typeof context[ON_DEFERRED_SETTLED] === 'function') {
            try {
              context[ON_DEFERRED_SETTLED]();
            } catch (err) {
              handleError(err, { type, lc });
            }
          }
        });
      });
    } else {
      try {
        context[DEFERRED_PENDING] = 0;
      } catch {
      }
      if (typeof context[ON_DEFERRED_SETTLED] === 'function') {
        try {
          context[ON_DEFERRED_SETTLED]();
        } catch (err) {
          handleError(err, { type, lc });
        }
      }
    }

    return results;
  }

  function runAsync(type, context = {}) {
    const hooks = collect(type, context).filter((hook) => allowOnce(hook, context));
    const timeout = timeoutFor(type);
    if (!hooks.length) {
      emitBridgeEvent(lc, type, context);
      return Promise.resolve([]);
    }
    const runnableHooks = hooks.map((hook) => ({
      ...hook,
      options: { ...hook.options, lc },
    }));
    return runSeries(runnableHooks, context, async (hook, ctx) => {
      const start = now();
      const { hookContext, finish } = createHookContext(ctx);
      let timedOut = false;
      try {
        const value = await withTimeout(hook.fn(hookContext), timeout, () => {
          timedOut = true;
          finish('timeout');
          logger.warn(`hook "${type}" 超时（${timeout}ms）`, {
            type,
            hookId: hook.id,
          });
        });
        const end = now();
        metric(hook, start, end, timedOut ? 'timeout' : 'complete');
        emitBridgeEvent(lc, type, ctx);
        if (!timedOut) finish('complete');
        return value;
      } catch (err) {
        const end = now();
        finish('error');
        releaseOnce(hook, ctx);
        metric(hook, start, end, timedOut ? 'timeout' : 'error');
        emitBridgeEvent(lc, type, ctx);
        throw err;
      }
    });
  }

  function run(type, context = {}) {
    const kind = getHookKind(type, hookKinds);
    if (kind === 'async') return runAsync(type, context);
    if (kind === 'deferred') return runDeferred(type, context);
    return runSync(type, context);
  }

  function sortHooks(type) {
    return sortHooksByOrder(registry.get(type), directionFor(type));
  }

  return { run, runSync, runAsync, sortHooks, collect };
}
