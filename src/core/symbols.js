// 职责：调度器与元素管理器共享的内部约定 Symbol
// 使用 Symbol 键避免污染用户可见的 hook 上下文字段。

/** 只触发绑定到指定元素的 hook。 */
export const ELEMENT_ONLY = Symbol.for('lifecycle-kit.elementOnly');

/** 当前 deferred 批次中仍有未 settle 的异步 hook。 */
export const DEFERRED_PENDING = Symbol.for('lifecycle-kit.deferredPending');

/** deferred 批次全部 settle 后的回调。 */
export const ON_DEFERRED_SETTLED = Symbol.for('lifecycle-kit.onDeferredSettled');
