// 职责：资源加载事件桥接

const RESOURCE_TAGS = new Set([
  'IMG',
  'SCRIPT',
  'LINK',
  'IFRAME',
  'VIDEO',
  'AUDIO',
  'SOURCE',
]);

const RESOURCE_EVENT_HANDLED = Symbol.for('lifecycle-kit.resourceLoadHandled');

/**
 * 绑定资源加载事件。
 * @param {EventTarget|Document|Element} root 根节点
 * @param {object} lc 生命周期实例
 * @returns {void}
 */
export function bindResources(root, lc) {
  if (!root) return;
  const scope = lc.scope();

  scope.addEventListener(
    root,
    'load',
    (e) => {
      const el = e.target;
      if (!el || !RESOURCE_TAGS.has(el.tagName)) return;
      if (e[RESOURCE_EVENT_HANDLED]) return;
      e[RESOURCE_EVENT_HANDLED] = true;
      lc.run('resourceLoaded', {
        el,
        type: el.tagName.toLowerCase(),
        url: el.currentSrc || el.src || el.href || '',
        raw: e,
      });
    },
    true,
  );

  if (typeof window !== 'undefined') {
    scope.addEventListener(window, 'load', (e) => {
      lc.run('resourcesLoaded', { event: e, raw: e });
    });
  }

  if (typeof document !== 'undefined' && document.readyState === 'complete') {
    queueMicrotask(() =>
      lc.run('resourcesLoaded', { readyState: document.readyState, raw: document }),
    );
  }
}
