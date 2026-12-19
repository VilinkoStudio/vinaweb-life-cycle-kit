// 职责：页面卸载事件桥接

/**
 * 绑定卸载相关事件。
 * @param {object} lc 生命周期实例
 * @returns {void}
 */
export function bindUnload(lc) {
  if (typeof window === 'undefined') return;
  let leaving = false;

  window.addEventListener('beforeunload', (e) => {
    const results = lc.runSync('beforeLeave', { event: e });
    if (
      results.some((result) => typeof result === 'string' && result) ||
      e.defaultPrevented
    ) {
      e.preventDefault();
      e.returnValue = '';
      return '';
    }
    return undefined;
  });

  window.addEventListener('pagehide', (e) => {
    if (leaving) return;
    leaving = true;
    lc.runSync('pageUnload', { persisted: e.persisted });
    lc.scope().dispose();
  });

  window.addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    leaving = false;
    lc.run('pageRestore', { persisted: true, source: 'pageshow' });
  });
}
