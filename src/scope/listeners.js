// 职责：托管事件监听

/**
 * 托管事件监听。
 * @param {object} scope Scope
 * @param {EventTarget} target 事件目标
 * @param {string} type 事件类型
 * @param {Function} fn 回调
 * @param {boolean|AddEventListenerOptions} [options] 监听选项
 * @returns {void}
 */
export function addManagedListener(scope, target, type, fn, options) {
  if (!target || typeof target.addEventListener !== 'function') return;
  const signal = scope.signal;
  if (typeof options === 'boolean') {
    target.addEventListener(type, fn, { capture: options, signal });
    return;
  }
  target.addEventListener(type, fn, { ...(options || {}), signal });
}
