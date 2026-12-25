// 职责：lc:* 事件桥接

const lcIds = new WeakMap();
let nextLcId = 1;

function idFor(lc) {
  let id = lcIds.get(lc);
  if (!id) {
    id = nextLcId++;
    lcIds.set(lc, id);
  }
  return id;
}

// 内部对象/函数不应通过 CustomEvent.detail 暴露给任意 document 监听器。
const EXCLUDED_DETAIL_KEYS = new Set([
  'signal',
  'onCleanup',
  'finish',
  'raw',
  'context',
  'parent',
]);

/**
 * 构造对外安全的 detail 副本：跳过 Symbol 键、内部对象与函数，附加实例标识。
 * @param {object} context hook 上下文
 * @param {object} lc 生命周期实例
 * @returns {object} 净化后的 detail
 */
function safeDetail(context, lc) {
  const detail = { lcId: idFor(lc) };
  if (!context || typeof context !== 'object') return detail;
  for (const key of Object.keys(context)) {
    if (EXCLUDED_DETAIL_KEYS.has(key)) continue;
    const value = context[key];
    if (typeof value === 'function') continue;
    detail[key] = value;
  }
  return detail;
}

/**
 * 把 hook 调用桥接为 lc:* CustomEvent。
 * @param {object} lc 生命周期实例
 * @param {string} type hook 类型
 * @param {object} context 上下文
 * @returns {void}
 */
export function emitBridgeEvent(lc, type, context) {
  if (!lc || lc.options?.domEvents === false || lc.options?.ssr) return;
  if (context?.simulated) return;
  const el = context?.el;
  const target =
    el && el.isConnected && typeof el.dispatchEvent === 'function'
      ? el
      : typeof document !== 'undefined'
        ? document
        : typeof window !== 'undefined'
          ? window
          : null;
  if (!target || typeof target.dispatchEvent !== 'function') return;
  const prefix = lc.options?.eventPrefix ?? 'lc:';
  const name = `${prefix}${type}`;
  const detail = safeDetail(context, lc);
  try {
    const Ctor = globalThis.CustomEvent;
    let event;
    if (typeof Ctor === 'function') {
      event = new Ctor(name, {
        detail,
        bubbles: true,
        composed: true,
      });
    } else if (typeof document !== 'undefined' && typeof document.createEvent === 'function') {
      event = document.createEvent('CustomEvent');
      event.initCustomEvent(name, true, false, detail);
    } else {
      return;
    }
    target.dispatchEvent(event);
  } catch {
  }
}
