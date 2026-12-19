// 职责：文档就绪调度

/**
 * 绑定文档就绪事件。
 * @param {object} lc 生命周期实例
 * @param {Function} onReady 就绪回调
 * @returns {void}
 */
export function bindReady(lc, onReady) {
  const fire = () => {
    if (typeof onReady === 'function') onReady();
  };
  if (typeof document === 'undefined') {
    fire();
    return;
  }
  if (document.readyState === 'loading') {
    lc.scope().addEventListener(document, 'DOMContentLoaded', fire);
    return;
  }
  queueMicrotask(fire);
}
