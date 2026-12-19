// 职责：once 标记

const marks = new WeakMap();

/**
 * 判断某个 key 下的 hook 是否已执行。
 * @param {object} key 元素或 hook 记录
 * @param {number} hookId hook id
 * @returns {boolean} 是否已执行
 */
export function hasRun(key, hookId) {
  return marks.get(key)?.has(hookId) === true;
}

/**
 * 记录某个 key 下的 hook 已执行。
 * @param {object} key 元素或 hook 记录
 * @param {number} hookId hook id
 * @returns {void}
 */
export function markRun(key, hookId) {
  if (key === null || (typeof key !== 'object' && typeof key !== 'function')) return;
  let set = marks.get(key);
  if (!set) {
    set = new Set();
    marks.set(key, set);
  }
  set.add(hookId);
}

/**
 * 判断并记录 once 执行。
 * @param {object} key 元素或 hook 记录
 * @param {number} hookId hook id
 * @returns {boolean} 是否应当执行
 */
export function shouldRunOnce(key, hookId) {
  if (hasRun(key, hookId)) return false;
  markRun(key, hookId);
  return true;
}

/**
 * 清除某个 key 下的全部 once 标记。
 * @param {object} key 元素或 hook 记录
 * @returns {void}
 */
export function clearMarks(key) {
  marks.delete(key);
}
