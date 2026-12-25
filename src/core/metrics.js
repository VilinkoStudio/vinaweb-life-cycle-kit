// 职责：hook 耗时打点

/**
 * 兼容保留：实例选项已通过 lc.options 透传，不再维护全局默认配置，
 * 避免"先到先得"导致后创建实例的全局默认被静默忽略的 footgun。
 * @param {object} options 生命周期 options
 * @returns {void}
 */
export function configureMetrics(options) {}

/**
 * 上报一次 hook 执行耗时。
 * @param {{ type: string, hookId?: number, cost: number, start?: number, end?: number, status?: 'complete'|'error'|'timeout', lc?: object }} metric 打点
 * @returns {void}
 */
export function emitMetric(metric) {
  const options = metric.lc?.options ?? metric.options ?? {};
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
