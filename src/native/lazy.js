// 职责：懒加载资源事件

const RESOURCE_EVENT_HANDLED = Symbol.for('lifecycle-kit.resourceLoadHandled');

/**
 * 绑定懒加载资源事件。
 * @param {Element|Document} root 根节点
 * @param {object} lc 生命周期实例
 * @returns {void}
 */
export function bindLazy(root, lc) {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  lc.scope().addEventListener(
    root,
    'load',
    (e) => {
      const el = e.target;
      if (!el || typeof el.getAttribute !== 'function') return;
      if (el.getAttribute('loading') !== 'lazy') return;
      if (el.tagName !== 'IMG' && el.tagName !== 'IFRAME') return;
      if (e[RESOURCE_EVENT_HANDLED]) return;
      e[RESOURCE_EVENT_HANDLED] = true;
      lc.run('resourceLoaded', {
        el,
        type: el.tagName.toLowerCase(),
        url: el.currentSrc || el.src || '',
        raw: e,
      });
    },
    true,
  );
  root.querySelectorAll('img[loading="lazy"], iframe[loading="lazy"]').forEach((el) => {
    if (el.tagName === 'IMG' && el.complete) return;
    const scope = lc.scopeOf(el) ?? lc.scope();
    scope.addEventListener(
      el,
      'load',
      (e) => {
        if (e?.[RESOURCE_EVENT_HANDLED]) return;
        if (e) e[RESOURCE_EVENT_HANDLED] = true;
        lc.run('resourceLoaded', { el, type: el.tagName.toLowerCase(), raw: e });
      },
      { once: true },
    );
  });
}
