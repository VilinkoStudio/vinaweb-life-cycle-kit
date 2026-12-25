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
      const id = ++seq;
      // 排序键 seq 允许用户通过 options.seq 指定；id 仍保持内部唯一自增，
      // 用于 remove / once 标记，避免用户 seq 冲突破坏身份标识。
      const hookSeq =
        typeof options.seq === 'number' && Number.isFinite(options.seq)
          ? options.seq
          : seq;
      const hook = { id, type, fn, options: { ...options }, seq: hookSeq };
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
