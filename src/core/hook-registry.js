// 职责：hook 注册表

/**
 * 创建 hook 注册表。
 * @returns {object} Registry
 */
export function createRegistry() {
  const hooks = new Map();
  let seq = 0;

  return {
    hooks,

    add(type, fn, options = {}) {
      if (typeof fn !== 'function') return null;
      const hook = { id: ++seq, type, fn, options: { ...options }, seq };
      let list = hooks.get(type);
      if (!list) {
        list = [];
        hooks.set(type, list);
      }
      list.push(hook);
      return hook.id;
    },

    get(type) {
      return hooks.get(type) ?? [];
    },

    remove(type, id) {
      const list = hooks.get(type);
      if (!list) return false;
      const index = list.findIndex((hook) => hook.id === id);
      if (index < 0) return false;
      list.splice(index, 1);
      if (!list.length) hooks.delete(type);
      return true;
    },

    types() {
      return [...hooks.keys()];
    },

    all() {
      const out = [];
      for (const list of hooks.values()) out.push(...list);
      return out;
    },

    clear() {
      hooks.clear();
    },

    size() {
      let count = 0;
      for (const list of hooks.values()) count += list.length;
      return count;
    },
  };
}
