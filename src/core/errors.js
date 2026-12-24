// 职责：错误收集与上报（按实例隔离，避免多实例互相污染）
import { configureMetrics } from './metrics.js';

let defaultOptions = {};
let defaultConfigured = false;
/** 错误队列默认保留上限，避免长期运行或高频报错时无界增长导致内存泄漏。 */
export const DEFAULT_MAX_ERRORS = 100;
/** 无实例时的默认错误队列（向后兼容导出）。 */
export const reportQueue = [];
/** 按 lifecycle 实例隔离的错误队列，使用 WeakMap 避免持有实例引用。 */
const instanceQueues = new WeakMap();

function limitFor(options) {
  const value = options?.maxErrors;
  if (typeof value === 'number' && Number.isFinite(value) && value >= 1) {
    return Math.floor(value);
  }
  return DEFAULT_MAX_ERRORS;
}

function appendError(queue, payload, max) {
  queue.push(payload);
  if (queue.length > max) {
    // 丢弃最旧的错误，保留最近 max 条，避免 error/element 等引用长期滞留
    queue.splice(0, queue.length - max);
  }
}

/**
 * 配置兜底错误处理选项；仅首次生效，避免后创建的实例覆盖前一个实例的默认配置。
 * 各实例通过自身的 options 隔离，互不干扰。
 */
export function configureErrors(options) {
  if (!defaultConfigured) {
    defaultOptions = options || {};
    defaultConfigured = true;
  }
}

function queueFor(lc) {
  if (!lc || typeof lc !== 'object') return reportQueue;
  let q = instanceQueues.get(lc);
  if (!q) {
    q = [];
    instanceQueues.set(lc, q);
  }
  return q;
}

export function getReportQueue(lc) {
  return queueFor(lc);
}

export function clearReportQueue(lc) {
  if (lc && typeof lc === 'object') {
    const q = instanceQueues.get(lc);
    if (q) q.length = 0;
    return;
  }
  reportQueue.length = 0;
}

export function handleError(err, ctx) {
  ctx = ctx || {};
  const options = ctx.lc?.options ?? ctx.options ?? defaultOptions;
  const payload = {
    type: ctx.type,
    hookId: ctx.hookId,
    element: ctx.element,
    meta: ctx.meta,
    fatal: !!ctx.fatal,
    error: err,
  };
  // 按实例隔离记录，并有界裁剪，避免多个 lifecycle 实例的错误混入同一队列或无限增长
  appendError(queueFor(ctx.lc), payload, limitFor(options));
  if (typeof options.onError === 'function') {
    options.onError(err, payload);
  }
  // 未配置 onError 时至少告警，避免错误被完全静默；debug 模式下输出完整信息
  else if (typeof console !== 'undefined' && typeof console.warn === 'function') {
    if (options.debug && typeof console.error === 'function') {
      console.error('[lifecycle-kit] hook error', payload);
    } else {
      console.warn('[lifecycle-kit] hook error (no onError configured):', payload.type || 'unknown', err);
    }
  }
  if (ctx.fatal) throw err;
}

export function setupErrorHandlers(options, registry) {
  configureErrors(options);
  configureMetrics(options);
  const sink = getReportQueue(options.lc);
  return () => {
    sink.length = 0;
  };
}
