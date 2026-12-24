// 职责：hook 耗时打点

let defaultOptions = {};
let defaultConfigured = false;

/**
 * 配置兜底打点选项；仅首次生效，避免后创建的实例覆盖前一个实例的默认配置。
 * 各实例通过自身的 options 隔离，互不干扰。
 * @param {object} options 生命周期 options
 * @returns {void}
 */
export function configureMetrics(options) {
  if (!defaultConfigured) {
    defaultOptions = options || {};
    defaultConfigured = true;
  }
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
