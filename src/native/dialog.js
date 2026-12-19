// 职责：dialog 事件桥接

import { applyInertBackground, removeInertBackground } from './a11y.js';

function isModal(el) {
  try {
    return typeof el.matches === 'function' && el.matches(':modal');
  } catch {
    return false;
  }
}

/**
 * 绑定 dialog 事件。
 * @param {EventTarget|Document|Element} root 根节点
 * @param {object} lc 生命周期实例
 * @returns {void}
 */
export function bindDialog(root, lc) {
  if (!root) return;
  const scope = lc.scope();
  const opened = new WeakSet();

  function notifyOpen(el, event) {
    if (opened.has(el)) return;
    opened.add(el);
    lc.run('dialogOpen', { el, event });
    if (isModal(el)) applyInertBackground(el, lc);
  }

  scope.addEventListener(
    root,
    'toggle',
    (e) => {
      const el = e.target;
      if (!el || el.tagName !== 'DIALOG') return;
      if (e.newState === 'open') {
        notifyOpen(el, e);
      } else {
        opened.delete(el);
        removeInertBackground(el, lc);
      }
    },
    true,
  );

  scope.addEventListener(
    root,
    'close',
    (e) => {
      const el = e.target;
      if (!el || el.tagName !== 'DIALOG') return;
      lc.run('dialogClose', { el, returnValue: el.returnValue, event: e });
      opened.delete(el);
      removeInertBackground(el, lc);
    },
    true,
  );

  scope.addEventListener(
    root,
    'cancel',
    (e) => {
      const el = e.target;
      if (!el || el.tagName !== 'DIALOG') return;
      const results = lc.runSync('dialogCancel', { el, event: e });
      if (results.some((result) => result === true)) e.preventDefault();
    },
    true,
  );

  scope.addEventListener(
    root,
    'click',
    (e) => {
      const el = e.target;
      if (!el || el.tagName !== 'DIALOG') return;
      lc.run('dialogBackdropClick', { el, event: e });
    },
    true,
  );

  if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
    const mo = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        const el = mutation.target;
        if (!el || el.tagName !== 'DIALOG') continue;
        if (el.hasAttribute('open')) notifyOpen(el, null);
        else opened.delete(el);
      }
    });
    try {
      mo.observe(document.documentElement || document, {
        subtree: true,
        attributes: true,
        attributeFilter: ['open'],
      });
      scope.onCleanup(() => mo.disconnect());
    } catch {
    }
  }
}
