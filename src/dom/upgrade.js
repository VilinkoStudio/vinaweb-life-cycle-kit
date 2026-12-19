// 职责：自定义元素升级

/**
 * 等待自定义元素定义。
 * @param {string} tagName 标签名
 * @param {object} lc 生命周期实例
 * @returns {Promise<void>} 定义完成
 */
export function waitForUpgrade(tagName, lc) {
  const ce =
    globalThis.customElements ??
    (typeof window !== 'undefined' ? window.customElements : undefined);
  if (!ce || typeof ce.whenDefined !== 'function') {
    return Promise.resolve();
  }
  const promise = ce.whenDefined(tagName);
  promise.then(() => lc.run('upgraded', { tagName, raw: promise }));
  return promise;
}

/**
 * 注册未定义自定义元素的升级等待。
 * @param {Element|Document} root 根节点
 * @param {object} lc 生命周期实例
 * @returns {void}
 */
export function bindUpgrade(root, lc) {
  if (!root) return;
  const ce =
    globalThis.customElements ??
    (typeof window !== 'undefined' ? window.customElements : undefined);
  if (!ce) return;
  const handle = (el) => {
    if (!el || !el.localName || !el.localName.includes('-')) return;
    if (typeof ce.get === 'function' && ce.get(el.localName)) return;
    waitForUpgrade(el.localName, lc);
  };
  if (root.nodeType === 1) handle(root);
  if (typeof root.querySelectorAll !== 'function') return;
  try {
    root.querySelectorAll(':not(:defined)').forEach(handle);
  } catch {
    try {
      root.querySelectorAll('*').forEach(handle);
    } catch {
    }
  }
}
