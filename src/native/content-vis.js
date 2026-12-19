// 职责：内容可见性事件

/**
 * 监听内容可见性变化。
 *
 * 优先使用原生 contentvisibilityautostatechange：它由浏览器在元素进入/离开
 * content-visibility:auto 的跳过状态时触发，无论样式来自 CSS 文件、内联
 * style 还是类名。旧浏览器回退到 IntersectionObserver + 选择器。
 *
 * @param {Element|Document} root 根节点
 * @param {object} lc 生命周期实例
 * @returns {void}
 */
export function bindContentVis(root, lc) {
  if (!root || typeof root.addEventListener !== 'function') return;
  const scope = lc.scope();

  const supportsAutoState =
    typeof Element !== 'undefined' &&
    'oncontentvisibilityautostatechange' in Element.prototype;

  if (supportsAutoState) {
    scope.addEventListener(
      root,
      'contentvisibilityautostatechange',
      (e) => {
        const el = e.target;
        if (!el) return;
        lc.run(e.started ? 'contentRender' : 'contentUnrender', {
          el,
          raw: e,
          started: !!e.started,
        });
      },
      true,
    );
    return;
  }

  if (typeof IntersectionObserver === 'undefined') return;
  const io = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      const el = entry.target;
      if (entry.isIntersecting) lc.run('contentRender', { el, entry, raw: entry });
      else lc.run('contentUnrender', { el, entry, raw: entry });
    });
  });
  // 回退路径依赖内联 style 或 .content-vis 类名，CSS 文件中的规则无法被选择器命中。
  const selector = '[style*="content-visibility"], .content-vis';
  if (root.nodeType === 1 && root.matches?.(selector)) io.observe(root);
  if (typeof root.querySelectorAll === 'function') {
    root.querySelectorAll(selector).forEach((el) => io.observe(el));
  }
  scope.onCleanup(() => io.disconnect());
}
