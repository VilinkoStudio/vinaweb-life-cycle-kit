// 职责：响应式图片媒体查询

/**
 * 绑定 picture 媒体查询。
 *
 * 除 boot 时的静态扫描外，还会通过 MutationObserver 监听动态插入的
 * <picture><source>，避免动态内容的 mediaChanged 监听缺失。
 *
 * @param {Element|Document} root 根节点
 * @param {object} lc 生命周期实例
 * @returns {void}
 */
export function bindPicture(root, lc) {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;

  const scope = lc.scopeOf(root) ?? lc.scope();
  const bound = new WeakSet();

  function bindSource(source) {
    if (!source || bound.has(source)) return;
    const media = source.getAttribute('media');
    if (!media) return;
    bound.add(source);
    const mql = window.matchMedia(media);
    const handler = (e) =>
      lc.run('mediaChanged', { media, matches: e.matches, source, raw: e });
    const elScope = lc.scopeOf(source) ?? scope;
    if (typeof mql.addEventListener === 'function') {
      elScope.addEventListener(mql, 'change', handler);
    } else if (typeof mql.addListener === 'function') {
      mql.addListener(handler);
      elScope.onCleanup(() => mql.removeListener(handler));
    }
  }

  const selector = 'picture source';
  if (root.nodeType === 1 && root.matches?.(selector)) bindSource(root);
  root.querySelectorAll(selector).forEach(bindSource);

  if (typeof MutationObserver !== 'undefined') {
    const mo = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        mutation.addedNodes.forEach((node) => {
          if (node.nodeType !== 1) return;
          if (node.matches?.(selector)) bindSource(node);
          node.querySelectorAll?.(selector).forEach(bindSource);
        });
      }
    });
    try {
      mo.observe(root, { childList: true, subtree: true });
      scope.onCleanup(() => mo.disconnect());
    } catch {
    }
  }
}
