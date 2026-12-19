// 职责：页面卸载事件桥接

const BEFORE_UNLOAD_MESSAGE = 'unsaved changes';

/**
 * 绑定卸载相关事件。
 *
 * 注意：pagehide 不销毁根 scope。原生能力桥接（visibility / focus / dialog /
 * command / streaming / content-vis / picture / resources）都注册在根 scope 上，
 * 若在 pagehide 时 dispose 根 scope，bfcache 恢复后这些监听将永久失效。
 * 页面真正卸载时浏览器会自行回收，无需手动清理。
 *
 * @param {object} lc 生命周期实例
 * @returns {void}
 */
export function bindUnload(lc) {
  if (typeof window === 'undefined') return;
  let leaving = false;
  const scope = lc.scope();

  scope.addEventListener(
    window,
    'beforeunload',
    (e) => {
      const results = lc.runSync('beforeLeave', { event: e, raw: e });
      if (
        results.some((result) => typeof result === 'string' && result) ||
        e.defaultPrevented
      ) {
        e.preventDefault();
        e.returnValue = BEFORE_UNLOAD_MESSAGE;
        return BEFORE_UNLOAD_MESSAGE;
      }
      return undefined;
    },
  );

  scope.addEventListener(
    window,
    'pagehide',
    (e) => {
      if (leaving) return;
      leaving = true;
      lc.runSync('pageUnload', { persisted: e.persisted, raw: e });
    },
  );

  scope.addEventListener(
    window,
    'pageshow',
    (e) => {
      if (!e.persisted) return;
      leaving = false;
      lc.run('pageRestore', { persisted: true, source: 'pageshow', raw: e });
    },
  );
}
