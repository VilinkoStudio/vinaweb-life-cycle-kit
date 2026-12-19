// 职责：hook 调度

import {
  getHookKind,
  getHookTimeout,
} from './hook-kind.js';
import { sortHooks as sortHooksByOrder, directionFor } from './order.js';
import { shouldRunOnce } from './once.js';
import { handleError } from './errors.js';
import { emitMetric } from './metrics.js';
import { createLogger } from './logger.js';
import { withTimeout, runSeries } from '../runtime/async-hook.js';
import { emitBridgeEvent } from '../api/events.js';

/**
 * 判断函数是否 async 函数。
 * @param {*} fn 目标
 * @returns {boolean} 是否 async
 */
export function isAsyncFunction(fn) {
  if (typeof fn !== 'function') return false;
  if (fn.constructor?.name === 'AsyncFunction') return true;
  try {
    return /^\s*async\b/.test(Function.prototype.toString.call(fn));
  } catch {
    return false;
  }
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

  function now() {
    return globalThis.performance?.now?.() ?? Date.now();
  }

  function timeoutFor(type) {
    return getHookTimeout(type) ?? instanceOptions.hookTimeout ?? 3000;
  }

  function collect(type, context) {
    const hooks = registry.get(type).filter((hook) => {
      const bound = hook.options?._element;
      if (context?._elementOnly) {
        return bound !== undefined && bound !== null && bound === context.el;
      }
      if (bound !== undefined && bound !== null) {
        return context?.el === bound;
      }
      return true;
    });
    return sortHooksByOrder(hooks, directionFor(type));
  }

  function allowOnce(hook, context) {
    if (!hook.options?.once) return true;
    const el = context?.el;
    const key =
      el !== null && el !== undefined &&
      (typeof el === 'object' || typeof el === 'function')
        ? el
        : hook;
    return shouldRunOnce(key, hook.id);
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

  function metric(hook, start, end) {
    emitMetric({
      type: hook.type,
      hookId: hook.id,
      cost: end - start,
      start,
      end,
      lc,
      options: lc ? undefined : instanceOptions,
    });
  }

  function runSync(type, context = {}) {
    const hooks = collect(type, context);
    const results = [];
    if (!hooks.length) emitBridgeEvent(lc, type, context);
    for (const hook of hooks) {
      if (!allowOnce(hook, context)) continue;
      if (isAsyncFunction(hook.fn)) {
        logger.warn(`同步 hook "${type}" 不能是 async 函数，已跳过`, {
          type,
          hookId: hook.id,
        });
        continue;
      }
      const start = now();
      let result;
      let failed = false;
      try {
        result = hook.fn(context);
      } catch (err) {
        failed = true;
        report(hook, context, err);
      }
      const end = now();
      metric(hook, start, end);
      if (
        result !== null &&
        (typeof result === 'object' || typeof result === 'function') &&
        typeof result.then === 'function'
      ) {
        logger.warn(`同步 hook "${type}" 返回了 Promise，结果被忽略`, {
          type,
          hookId: hook.id,
        });
        try {
          result.catch?.((err) => report(hook, context, err));
        } catch {
        }
      } else if (!failed) {
        results.push(result);
      }
      emitBridgeEvent(lc, type, context);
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
      let result;
      let failed = false;
      try {
        result = hook.fn(context);
      } catch (err) {
        failed = true;
        report(hook, context, err);
      }
      if (isPromise(result)) {
        tail.push({ hook, start, promise: result });
      } else {
        const end = now();
        metric(hook, start, end);
        if (!failed) results.push(result);
        emitBridgeEvent(lc, type, context);
      }
    }

    if (tail.length) {
      try {
        context._deferredPending = tail.length;
      } catch {
      }
      queueMicrotask(() => {
        Promise.allSettled(
          tail.map(({ hook, promise }) =>
            withTimeout(promise, timeout, () => {
              logger.warn(`hook "${type}" 超时（${timeout}ms）`, {
                type,
                hookId: hook.id,
              });
            }),
          ),
        ).then((settled) => {
          settled.forEach((outcome, index) => {
            const { hook, start } = tail[index];
            const end = now();
            if (outcome.status === 'rejected') report(hook, context, outcome.reason);
            metric(hook, start, end);
            emitBridgeEvent(lc, type, context);
          });
          if (typeof context._onDeferredSettled === 'function') {
            try {
              context._onDeferredSettled();
            } catch (err) {
              handleError(err, { type, lc });
            }
          }
        });
      });
    } else {
      try {
        context._deferredPending = 0;
      } catch {
      }
      if (typeof context._onDeferredSettled === 'function') {
        try {
          context._onDeferredSettled();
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
    return runSeries(hooks, context, async (hook, ctx) => {
      const start = now();
      try {
        const value = await withTimeout(hook.fn(ctx), timeout, () => {
          logger.warn(`hook "${type}" 超时（${timeout}ms）`, {
            type,
            hookId: hook.id,
          });
        });
        const end = now();
        metric(hook, start, end);
        emitBridgeEvent(lc, type, ctx);
        return value;
      } catch (err) {
        const end = now();
        metric(hook, start, end);
        emitBridgeEvent(lc, type, ctx);
        throw err;
      }
    });
  }

  function run(type, context = {}) {
    const kind = getHookKind(type);
    if (kind === 'async') return runAsync(type, context);
    if (kind === 'deferred') return runDeferred(type, context);
    return runSync(type, context);
  }

  function sortHooks(type) {
    return sortHooksByOrder(registry.get(type), directionFor(type));
  }

  return { run, runSync, runAsync, sortHooks, collect };
}
