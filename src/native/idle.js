// 职责：空闲回调托管

import { handleError } from '../core/errors.js';

/**
 * 调度空闲回调。
 * @param {object} lc 生命周期实例
 * @param {Function} fn 空闲任务
 * @param {{ timeout?: number }} [options] 选项
 * @returns {*} idle id
 */
export function scheduleIdle(lc, fn, options = {}) {
  const scope = lc.scope();
  const run = (deadline) => {
    lc.run('idle', { deadline, fn, raw: deadline });
    try {
      if (typeof fn === 'function') fn(deadline);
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
    scope.onCleanup(() => {
      if (typeof globalThis.cancelIdleCallback === 'function') {
        globalThis.cancelIdleCallback(id);
      } else if (typeof window !== 'undefined' && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(id);
      }
    });
    return id;
  }

  const id = globalThis.setTimeout(
    () => run({ didTimeout: true, timeRemaining: () => 0 }),
    options?.timeout ?? 1,
  );
  scope.onCleanup(() => globalThis.clearTimeout(id));
  return id;
}
