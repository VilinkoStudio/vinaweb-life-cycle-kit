// 职责：异步 hook 工具

import { handleError } from '../core/errors.js';

/**
 * 为 Promise 添加超时。
 * @param {Promise<*>|*} promise 目标
 * @param {number} [timeout=0] 超时毫秒
 * @param {Function} [onTimeout] 超时回调
 * @returns {Promise<*>} 结果
 */
export function withTimeout(promise, timeout = 0, onTimeout) {
  const source = Promise.resolve(promise);
  if (!timeout || timeout <= 0) return source;
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = globalThis.setTimeout(() => {
      if (settled) return;
      settled = true;
      if (typeof onTimeout === 'function') {
        try {
          onTimeout();
        } catch {
        }
      }
      reject(new Error(`Hook timed out after ${timeout}ms`));
    }, timeout);
    source.then(
      (value) => {
        if (settled) return;
        settled = true;
        globalThis.clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        if (settled) return;
        settled = true;
        globalThis.clearTimeout(timer);
        reject(err);
      },
    );
  });
}

/**
 * 串行执行 hook。
 * @param {Array<object>} hooks hook 列表
 * @param {object} context 上下文
 * @param {Function} [executor] 自定义执行器
 * @returns {Promise<Array<*>>} 结果列表
 */
export async function runSeries(hooks, context, executor) {
  const results = [];
  for (const hook of hooks) {
    try {
      const result = executor
        ? await executor(hook, context)
        : await hook.fn(context);
      results.push(result);
    } catch (err) {
      const lc = context?.lc ?? hook.options?.lc;
      handleError(err, {
        type: hook.type,
        hookId: hook.id,
        element: context?.el,
        meta: context?.meta,
        fatal: !!hook.options?.fatal,
        lc,
      });
      results.push(undefined);
    }
  }
  return results;
}

/**
 * 并行执行 hook。
 * @param {Array<object>} hooks hook 列表
 * @param {object} context 上下文
 * @param {Function} [executor] 自定义执行器
 * @returns {Promise<Array<*>>} 结果列表
 */
export async function runParallel(hooks, context, executor) {
  return Promise.all(
    hooks.map(async (hook) => {
      try {
        return executor ? await executor(hook, context) : await hook.fn(context);
      } catch (err) {
        const lc = context?.lc ?? hook.options?.lc;
        handleError(err, {
          type: hook.type,
          hookId: hook.id,
          element: context?.el,
          meta: context?.meta,
          fatal: !!hook.options?.fatal,
          lc,
        });
        return undefined;
      }
    }),
  );
}
