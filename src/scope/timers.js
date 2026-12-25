// 职责：托管定时器

import { handleError } from '../core/errors.js';

/**
 * 托管 setTimeout。
 * @param {object} scope Scope
 * @param {Function} fn 回调
 * @param {number} [ms=0] 延迟
 * @param {...*} args 透传给回调的实参
 * @returns {*} 定时器 id
 */
export function managedSetTimeout(scope, fn, ms = 0, ...args) {
  const lc = scope._lc;
  const id = globalThis.setTimeout(() => {
    try {
      fn(...args);
    } catch (err) {
      handleError(err, { type: 'timer', lc });
    }
  }, ms);
  scope.onCleanup(() => globalThis.clearTimeout(id));
  return id;
}

/**
 * 托管 setInterval。
 * @param {object} scope Scope
 * @param {Function} fn 回调
 * @param {number} [ms=0] 间隔
 * @param {...*} args 透传给回调的实参
 * @returns {*} 定时器 id
 */
export function managedSetInterval(scope, fn, ms = 0, ...args) {
  const lc = scope._lc;
  const id = globalThis.setInterval(() => {
    try {
      fn(...args);
    } catch (err) {
      handleError(err, { type: 'timer', lc });
    }
  }, ms);
  scope.onCleanup(() => globalThis.clearInterval(id));
  return id;
}
