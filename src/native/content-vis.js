// 职责：内容可见性事件

/**
 * 监听内容可见性变化。
 * @param {Element|Document} root 根节点
 * @param {object} lc 生命周期实例
 * @returns {void}
 */
export function bindContentVis(root, lc) {
  if (!root || typeof IntersectionObserver === 'undefined') return;
  if (typeof root.querySelectorAll !== 'function') return;
  const io = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      const el = entry.target;
      if (entry.isIntersecting) lc.run('contentRender', { el, entry });
      else lc.run('contentUnrender', { el, entry });
    });
  });
  const selector = '[style*="content-visibility"], .content-vis';
  if (root.nodeType === 1 && root.matches?.(selector)) io.observe(root);
  root.querySelectorAll(selector).forEach((el) => io.observe(el));
  lc.scope().onCleanup(() => io.disconnect());
}
