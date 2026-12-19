// 职责：lc:* 事件桥接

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
  const target =
    typeof document !== 'undefined'
      ? document
      : typeof window !== 'undefined'
        ? window
        : null;
  if (!target || typeof target.dispatchEvent !== 'function') return;
  const name = `lc:${type}`;
  try {
    const Ctor = globalThis.CustomEvent;
    let event;
    if (typeof Ctor === 'function') {
      event = new Ctor(name, {
        detail: context,
        bubbles: true,
        composed: true,
      });
    } else if (typeof document !== 'undefined' && typeof document.createEvent === 'function') {
      event = document.createEvent('CustomEvent');
      event.initCustomEvent(name, true, false, context);
    } else {
      return;
    }
    target.dispatchEvent(event);
  } catch {
  }
}

/**
 * 事件桥接占位。
 * @param {object} lc 生命周期实例
 * @returns {void}
 */
export function bindEvents(lc) {
  void lc;
}
