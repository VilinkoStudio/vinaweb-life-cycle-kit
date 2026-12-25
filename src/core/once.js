// 职责：once 执行标记（每实例独立 WeakMap，避免跨实例 hookId 串号）

/**
 * 创建实例级 once 标记表。
 * 不同实例的 hookId 均从 1 开始，若共享全局 marks 会对同一元素误判"已执行"，
 * 因此标记表必须按实例隔离；WeakMap 键为元素或函数对象，不阻止 GC。
 * @returns {{ hasRun: Function, markRun: Function, unmarkRun: Function, shouldRunOnce: Function, clear: Function }}
 */
export function createOnceStore() {
  let marks = new WeakMap();

  function hasRun(key, hookId) {
    if (!key || (typeof key !== 'object' && typeof key !== 'function')) return false;
    const ids = marks.get(key);
    return ids ? ids.has(hookId) : false;
  }

  function markRun(key, hookId) {
    if (!key || (typeof key !== 'object' && typeof key !== 'function')) return;
    let ids = marks.get(key);
    if (!ids) {
      ids = new Set();
      marks.set(key, ids);
    }
    ids.add(hookId);
  }

  function unmarkRun(key, hookId) {
    if (!key || (typeof key !== 'object' && typeof key !== 'function')) return;
    const ids = marks.get(key);
    if (ids) ids.delete(hookId);
  }

  function clear() {
    // WeakMap 不可枚举，整体替换引用即可释放全部旧标记，由 GC 回收
    marks = new WeakMap();
  }

  return {
    hasRun,
    markRun,
    unmarkRun,
    clear,
    shouldRunOnce(key, hookId) {
      if (hasRun(key, hookId)) return false;
      markRun(key, hookId);
      return true;
    },
    get marks() {
      return marks;
    },
  };
}

/** 模块级兼容回退标记表；仅在未提供实例 store 的独立调用中使用。 */
export const marks = new WeakMap();

function hasRun(key, hookId, store) {
  if (store) return store.hasRun(key, hookId);
  if (!key || (typeof key !== 'object' && typeof key !== 'function')) return false;
  const ids = marks.get(key);
  return ids ? ids.has(hookId) : false;
}

function markRun(key, hookId, store) {
  if (store) {
    store.markRun(key, hookId);
    return;
  }
  if (!key || (typeof key !== 'object' && typeof key !== 'function')) return;
  let ids = marks.get(key);
  if (!ids) {
    ids = new Set();
    marks.set(key, ids);
  }
  ids.add(hookId);
}

/**
 * 撤销一次性 hook 的执行标记。
 * 当 hook 抛错或超时时调用，避免 once hook 因一次失败而永久失效、无法重试。
 * @param {object} key 元素或 hook 引用
 * @param {number|string} hookId hook 标识
 * @param {object} [store] 实例级标记表
 * @returns {void}
 */
export function unmarkOnce(key, hookId, store) {
  if (store) {
    store.unmarkRun?.(key, hookId);
    return;
  }
  if (!key || (typeof key !== 'object' && typeof key !== 'function')) return;
  const ids = marks.get(key);
  if (ids) ids.delete(hookId);
}

/**
 * 检查并执行一次性 hook，返回是否允许执行。
 * @param {object} key 元素或 hook 引用
 * @param {number|string} hookId hook 标识
 * @param {object} [store] 实例级标记表
 * @returns {boolean} 是否允许执行
 */
export function shouldRunOnce(key, hookId, store) {
  if (hasRun(key, hookId, store)) return false;
  markRun(key, hookId, store);
  return true;
}
