// 职责：hook 耗时打点

let defaultOptions = {};

/**
 * 配置默认打点选项。
 * @param {object} options 生命周期 options
 * @returns {void}
 */
export function configureMetrics(options) {
  defaultOptions = options || {};
}

/**
 * 上报一次 hook 执行耗时。
 * @param {{ type: string, hookId?: number, cost: number, start?: number, end?: number, status?: 'complete'|'error'|'timeout', lc?: object }} metric 打点
 * @returns {void}
 */
export function emitMetric(metric) {
  const options = metric.lc?.options ?? metric.options ?? defaultOptions;
  const { lc, options: _options, ...payload } = metric;
  if (typeof options.onMetric === 'function') {
    try {
      options.onMetric(payload);
    } catch (err) {
      if (options.debug && typeof console !== 'undefined') {
        console.error('[lifecycle-kit] onMetric threw', err);
      }
    }
  }
  if (options.debug && typeof console !== 'undefined' && typeof console.table === 'function') {
    console.table([
      {
        type: payload.type,
        hookId: payload.hookId,
        cost: payload.cost,
      },
    ]);
  }
}
