// 职责：局部更新监听

/**
 * 监听局部更新节点。
 * @param {Node} root 根节点
 * @param {object} lc 生命周期实例
 * @returns {void}
 */
export function bindStreaming(root, lc) {
  if (!root || typeof MutationObserver === 'undefined') return;
  const mo = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      mutation.addedNodes.forEach((node) => {
        if (node.nodeType !== 1) return;
        if (node.hasAttribute?.('data-patch')) {
          lc.run('patchApplied', { el: node, raw: mutation });
        }
        node.querySelectorAll?.('[data-patch]').forEach((el) => {
          lc.run('patchApplied', { el, raw: mutation });
        });
      });
    }
  });
  mo.observe(root, { childList: true, subtree: true });
  lc.scope().onCleanup(() => mo.disconnect());
}
