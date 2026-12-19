// 职责：托管观察器

/**
 * 观察元素尺寸。
 * @param {Element} el 元素
 * @param {object} lc 生命周期实例
 * @returns {ResizeObserver|null} observer
 */
export function observeResize(el, lc) {
  if (typeof ResizeObserver === 'undefined') return null;
  const scope = lc.scopeOf(el) ?? lc.scope();
  const ro = new ResizeObserver((entries) => {
    lc.run('resized', { el, entries, raw: ro });
  });
  ro.observe(el);
  scope.onCleanup(() => ro.disconnect());
  return ro;
}

/**
 * 观察元素可见性。
 * @param {Element} el 元素
 * @param {object} lc 生命周期实例
 * @param {IntersectionObserverInit} [options] 选项
 * @returns {IntersectionObserver|null} observer
 */
export function observeIntersection(el, lc, options) {
  if (typeof IntersectionObserver === 'undefined') return null;
  const scope = lc.scopeOf(el) ?? lc.scope();
  const io = new IntersectionObserver((entries) => {
    lc.run('intersected', { el, entries, raw: io });
  }, options);
  io.observe(el);
  scope.onCleanup(() => io.disconnect());
  return io;
}
