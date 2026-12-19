// 职责：响应式图片媒体查询

/**
 * 绑定 picture 媒体查询。
 * @param {Element|Document} root 根节点
 * @param {object} lc 生命周期实例
 * @returns {void}
 */
export function bindPicture(root, lc) {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
  root.querySelectorAll('picture source').forEach((source) => {
    const media = source.getAttribute('media');
    if (!media) return;
    const mql = window.matchMedia(media);
    const handler = (e) => lc.run('mediaChanged', { media, matches: e.matches, source });
    const scope = lc.scopeOf(source) ?? lc.scope();
    if (typeof mql.addEventListener === 'function') {
      scope.addEventListener(mql, 'change', handler);
    } else if (typeof mql.addListener === 'function') {
      mql.addListener(handler);
      scope.onCleanup(() => mql.removeListener(handler));
    }
  });
}
