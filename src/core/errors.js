// 职责：错误捕获与上报

let defaultOptions = {};

/** 错误上报队列。 */
export const reportQueue = [];

/**
 * 配置默认错误处理选项。
 * @param {object} options 生命周期 options
 * @returns {void}
 */
export function configureErrors(options) {
  defaultOptions = options || {};
}

/**
 * 处理 hook 错误。
 * @param {unknown} err 错误
 * @param {{ type?: string, hookId?: number, element?: Element, meta?: object, fatal?: boolean, lc?: object }} [ctx] 上下文
 * @returns {void}
 */
export function handleError(err, ctx = {}) {
  const options = ctx.lc?.options ?? ctx.options ?? defaultOptions;
  const payload = {
    type: ctx.type,
    hookId: ctx.hookId,
    element: ctx.element ?? ctx.el,
    meta: ctx.meta,
    fatal: !!ctx.fatal,
    error: err,
  };
  reportQueue.push(payload);
  if (options && typeof options.onError === 'function') {
    try {
      options.onError(err, payload);
    } catch (onErrorErr) {
      if (options.debug && typeof console !== 'undefined') {
        console.error('[lifecycle-kit] onError threw', onErrorErr);
      }
    }
  }
  if (ctx.fatal) throw err;
}

/**
 * 读取错误上报队列。
 * @returns {Array<object>} 队列
 */
export function getReportQueue() {
  return reportQueue;
}

/**
 * 清空错误上报队列。
 * @returns {void}
 */
export function clearReportQueue() {
  reportQueue.length = 0;
}
