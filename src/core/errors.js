// 职责：错误收集与上报（按实例隔离，避免多实例互相污染）
import { configureMetrics } from './metrics.js';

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
 * 兼容保留：实例选项已通过 lc.options 透传，不再维护全局默认配置，
 * 避免"先到先得"导致后创建实例的全局默认被静默忽略的 footgun。
 */
export function configureErrors() {}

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
  const options = ctx.lc?.options ?? ctx.options ?? {};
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
  // fatal 仅标记严重级别（payload.fatal / onError 可据此升级处理），
  // 不在此处 throw 中断调度遍历，以保证后续 hook 与清理链收敛，与 Scope.dispose 容错语义一致。
}

export function setupErrorHandlers(options, registry) {
  configureErrors(options);
  configureMetrics(options);
  const sink = getReportQueue(options.lc);
  return () => {
    sink.length = 0;
  };
}
