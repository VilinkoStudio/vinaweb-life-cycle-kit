// 职责：资源加载事件桥接

const RESOURCE_TAGS = new Set([
  'IMG',
  'SCRIPT',
  'LINK',
  'IFRAME',
  'VIDEO',
  'AUDIO',
  'SOURCE',
  // SVG 内的 <image> 等元素 tagName 为小写，需按大写归一后匹配
  'IMAGE',
]);

// 每个实例独立的已处理事件标记表，避免 Symbol.for 全局标记导致
// 第二个实例的 resourceLoaded 被第一个实例拦掉。WeakMap 以 Event 为键，随事件回收。
const handledByLc = new WeakMap();
function handledSetFor(lc) {
  const key = lc && (typeof lc === 'object' || typeof lc === 'function') ? lc : globalThis;
  let set = handledByLc.get(key);
  if (!set) {
    set = new WeakSet();
    handledByLc.set(key, set);
  }
  return set;
}

/**
 * 判断某个资源 load 事件是否已被当前实例处理过。
 * @param {Event} e 事件
 * @param {object} lc 生命周期实例
 * @returns {boolean} 是否已处理
 */
export function isResourceHandled(e, lc) {
  return handledSetFor(lc).has(e);
}

/**
 * 标记某个资源 load 事件已被当前实例处理。
 * @param {Event} e 事件
 * @param {object} lc 生命周期实例
 * @returns {void}
 */
export function markResourceHandled(e, lc) {
  handledSetFor(lc).add(e);
}

/**
 * 绑定资源加载事件。
 * @param {EventTarget|Document|Element} root 根节点
 * @param {object} lc 生命周期实例
 * @returns {void}
 */
export function bindResources(root, lc) {
  if (!root) return;
  const scope = lc.scope();
  const handled = handledSetFor(lc);

  scope.addEventListener(
    root,
    'load',
    (e) => {
      const el = e.target;
      const tag = el?.tagName ? String(el.tagName).toUpperCase() : '';
      if (!el || !RESOURCE_TAGS.has(tag)) return;
      if (handled.has(e)) return;
      handled.add(e);
      lc.run('resourceLoaded', {
        el,
        type: tag.toLowerCase(),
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
