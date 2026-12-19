// 职责：Popover 事件桥接

import { applyInertBackground, removeInertBackground } from './a11y.js';

/**
 * 绑定 Popover 事件。
 * @param {EventTarget|Document|Element} root 根节点
 * @param {object} lc 生命周期实例
 * @returns {void}
 */
export function bindPopover(root, lc) {
  if (!root) return;
  lc.scope().addEventListener(
    root,
    'toggle',
    (e) => {
      const el = e.target;
      if (!el || typeof el.hasAttribute !== 'function' || !el.hasAttribute('popover')) return;
      const open =
        e.newState === 'open' ||
        (e.newState === undefined && el.matches?.(':popover-open'));
      const type = open ? 'popoverOpen' : 'popoverClose';
      lc.run(type, {
        el,
        state: e.newState ?? (open ? 'open' : 'closed'),
        source: e.source,
        event: e,
        raw: e,
      });
      if (open) applyInertBackground(el, lc);
      else removeInertBackground(el, lc);
    },
    true,
  );
}
