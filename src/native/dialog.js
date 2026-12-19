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

  function notifyOpen(el, event, raw = event) {
    if (opened.has(el)) return;
    opened.add(el);
    lc.run('dialogOpen', { el, event, raw });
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
      lc.run('dialogClose', { el, returnValue: el.returnValue, event: e, raw: e });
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
      const results = lc.runSync('dialogCancel', { el, event: e, raw: e });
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
      // e.target === dialog 也可能是点击了 dialog 自身的 padding。
      // 只有坐标落在 dialog 边框之外才视为 backdrop 点击。
      const rect =
        typeof el.getBoundingClientRect === 'function'
          ? el.getBoundingClientRect()
          : null;
      const { clientX: x, clientY: y } = e;
      const isBackdrop =
        !!rect &&
        Number.isFinite(x) &&
        Number.isFinite(y) &&
        (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom);
      if (!isBackdrop) return;
      lc.run('dialogBackdropClick', { el, event: e, raw: e, isBackdrop: true });
    },
    true,
  );

  if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
    const mo = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        const el = mutation.target;
        if (!el || el.tagName !== 'DIALOG') continue;
        if (el.hasAttribute('open')) notifyOpen(el, null, mutation);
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
