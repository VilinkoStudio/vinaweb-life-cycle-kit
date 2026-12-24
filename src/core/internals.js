// 职责：以弱映射保存 lifecycle 实例的私有内部引用，避免在公共对象上暴露下划线属性。
const store = new WeakMap();

/** 关联实例与内部依赖（registry / scheduler / logger）。 */
export function setInternals(lc, internals) {
  if (lc && typeof lc === 'object') store.set(lc, internals);
}

/** 获取实例内部依赖；非 lifecycle 实例返回 undefined。 */
export function getInternals(lc) {
  return lc && typeof lc === 'object' ? store.get(lc) : undefined;
}
