// 职责：无障碍辅助

/**
 * 设置背景 inert。
 * @param {Element} topEl top-layer 元素
 * @param {object} lc 生命周期实例
 * @returns {void}
 */
export function applyInertBackground(topEl, lc) {
  if (typeof document === 'undefined' || !document.body) return;
  [...document.body.children].forEach((el) => {
    if (el === topEl || el.hasAttribute('inert')) return;
    el.setAttribute('inert', '');
    el._lcInertBy = topEl;
    lc.run('inertApplied', { el, by: topEl });
  });
}

/**
 * 移除背景 inert。
 * @param {Element} topEl top-layer 元素
 * @param {object} lc 生命周期实例
 * @returns {void}
 */
export function removeInertBackground(topEl, lc) {
  if (typeof document === 'undefined') return;
  document.querySelectorAll('[inert]').forEach((el) => {
    if (el._lcInertBy !== topEl) return;
    el.removeAttribute('inert');
    delete el._lcInertBy;
    lc.run('inertRemoved', { el, by: topEl });
  });
}

/**
 * 绑定焦点事件。
 * @param {object} lc 生命周期实例
 * @returns {void}
 */
export function bindFocus(lc) {
  if (typeof document === 'undefined') return;
  const scope = lc.scope();

  scope.addEventListener(
    document,
    'focusin',
    (e) => {
      lc.run('focusIn', { el: e.target });
    },
    true,
  );

  scope.addEventListener(
    document,
    'focusout',
    (e) => {
      lc.run('focusOut', { el: e.target, related: e.relatedTarget });
    },
    true,
  );

  if (typeof MutationObserver === 'undefined') return;
  const mo = new MutationObserver((muts) => {
    for (const mutation of muts) {
      mutation.addedNodes.forEach((node) => {
        if (node.nodeType !== 1) return;
        const auto = node.matches?.('[autofocus]')
          ? node
          : node.querySelector?.('[autofocus]');
        if (auto) {
          queueMicrotask(() => lc.run('autoFocused', { el: auto }));
        }
      });
    }
  });
  const target = document.body || document.documentElement;
  if (target) mo.observe(target, { childList: true, subtree: true });
  scope.onCleanup(() => mo.disconnect());
}
