// 职责：属性代理

const proxyMap = new WeakMap();

/**
 * 为元素创建属性代理。
 * @param {Element} el 元素
 * @param {object} lc 生命周期实例
 * @returns {Proxy} 属性代理
 */
export function createPropProxy(el, lc) {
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
 * @returns {Proxy|undefined} 属性代理
 */
export function getPropProxy(el) {
  return proxyMap.get(el);
}
