// 职责：页面可见性事件桥接

/**
 * 绑定页面可见性事件。
 * @param {object} lc 生命周期实例
 * @returns {void}
 */
export function bindVisibility(lc) {
  if (typeof document === 'undefined') return;
  lc.scope().addEventListener(document, 'visibilitychange', (event) => {
    const hidden = document.visibilityState === 'hidden';
    lc.run('visibilityChange', { hidden, raw: event });
    lc.run(hidden ? 'pageHide' : 'pageRestore', {
      hidden,
      source: 'visibilitychange',
      raw: event,
    });
  });
}
