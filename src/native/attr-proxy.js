// 职责：属性代理

// 代理表按 lifecycle 实例隔离：否则第一个实例占坑后，其它实例拿到同一个 Proxy，
// propChanged 只会派发给第一个实例，与全库宣称的"实例隔离"矛盾。
const proxyByLc = new WeakMap();

function cacheFor(lc) {
  const key = lc && (typeof lc === 'object' || typeof lc === 'function')
    ? lc
    : globalThis;
  let map = proxyByLc.get(key);
  if (!map) {
    map = new WeakMap();
    proxyByLc.set(key, map);
  }
  return map;
}

/**
 * 为元素创建属性代理。
 * @param {Element} el 元素
 * @param {object} lc 生命周期实例
 * @returns {Proxy} 属性代理
 */
export function createPropProxy(el, lc) {
  const proxyMap = cacheFor(lc);
  if (proxyMap.has(el)) return proxyMap.get(el);

  const target = {};
  const pending = new Map();
  let scheduled = false;

  const flush = () => {
    scheduled = false;
    const entries = [...pending.entries()];
    pending.clear();
    for (const [key, change] of entries) {
      if (Object.is(change.oldValue, change.newValue)) continue;
      lc.run('propChanged', {
        el,
        prop: key,
        oldValue: change.oldValue,
        newValue: change.newValue,
      });
    }
  };

  const proxy = new Proxy(target, {
    set(t, key, value) {
      const oldValue = t[key];
      if (Object.is(oldValue, value)) return true;
      t[key] = value;
      // 同步写回 DOM，使 props.checked = true 真正反映到元素上。
      if (typeof key === 'string' && el && key in el) {
        try {
          el[key] = value;
        } catch {
          // 只读属性忽略，仅保留代理内部状态与通知
        }
      }
      const existing = pending.get(key);
      if (existing) {
        existing.newValue = value;
      } else {
        pending.set(key, { oldValue, newValue: value });
      }
      if (!scheduled) {
        scheduled = true;
        queueMicrotask(flush);
      }
      return true;
    },
    get(t, key) {
      return t[key];
    },
  });

  proxyMap.set(el, proxy);
  return proxy;
}

/**
 * 读取已创建的元素属性代理。
 * @param {Element} el 元素
 * @param {object} [lc] 生命周期实例，未提供时使用默认缓存
 * @returns {Proxy|undefined} 属性代理
 */
export function getPropProxy(el, lc) {
  return cacheFor(lc).get(el);
}
