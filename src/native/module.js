// 职责：模块加载

/**
 * 预加载模块。
 * @param {string} url 模块地址
 * @param {object} lc 生命周期实例
 * @returns {HTMLLinkElement|null} link
 */
export function preloadModule(url, lc) {
  if (typeof document === 'undefined') return null;
  const link = document.createElement('link');
  link.rel = 'modulepreload';
  link.href = url;
  const scope = lc.scope();
  scope.addEventListener(link, 'load', (e) =>
    lc.run('moduleLoaded', { url, raw: e }),
  );
  document.head.appendChild(link);
  scope.onCleanup(() => link.remove?.());
  return link;
}

/**
 * 动态加载模块。
 * @param {string} url 模块地址
 * @param {object} lc 生命周期实例
 * @returns {Promise<*>} 模块命名空间
 */
export function importModule(url, lc) {
  return import(/* @vite-ignore */ url).then((module) => {
    lc.run('moduleLoaded', { url, module, raw: module });
    return module;
  });
}
