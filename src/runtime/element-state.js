// 职责：元素生命周期状态机

/** 元素状态常量。 */
export const ElemStatus = {
  IDLE: 'idle',
  SYNC_DONE: 'sync_done',
  ASYNC_PENDING: 'async_pending',
  READY: 'ready',
  ERROR: 'error',
  UNMOUNTED: 'unmounted',
};

const states = new WeakMap();

const ALLOWED = {
  [ElemStatus.IDLE]: new Set([ElemStatus.SYNC_DONE, ElemStatus.UNMOUNTED]),
  [ElemStatus.SYNC_DONE]: new Set([
    ElemStatus.ASYNC_PENDING,
    ElemStatus.ERROR,
    ElemStatus.UNMOUNTED,
  ]),
  [ElemStatus.ASYNC_PENDING]: new Set([
    ElemStatus.READY,
    ElemStatus.ERROR,
    ElemStatus.UNMOUNTED,
  ]),
  [ElemStatus.READY]: new Set([ElemStatus.UNMOUNTED]),
  [ElemStatus.ERROR]: new Set([ElemStatus.UNMOUNTED]),
  [ElemStatus.UNMOUNTED]: new Set([ElemStatus.IDLE]),
};

/**
 * 获取元素状态。
 * @param {Element} el 元素
 * @returns {{ status: string, cancelled: boolean, asyncPromise?: Promise<*> }} 状态
 */
export function getState(el) {
  let state = states.get(el);
  if (!state) {
    state = { status: ElemStatus.IDLE, cancelled: false };
    states.set(el, state);
  }
  return state;
}

/**
 * 校验并执行状态迁移。
 * @param {Element} el 元素
 * @param {string} next 目标状态
 * @returns {boolean} 是否迁移成功
 */
export function transition(el, next) {
  const state = getState(el);
  if (state.status === next) return true;
  if (!ALLOWED[state.status]?.has(next)) return false;
  if (
    next === ElemStatus.READY &&
    state.status === ElemStatus.ASYNC_PENDING &&
    state.cancelled
  ) {
    return false;
  }
  state.status = next;
  if (next === ElemStatus.UNMOUNTED) state.cancelled = true;
  if (next === ElemStatus.IDLE) state.cancelled = false;
  return true;
}

/**
 * 重置元素状态为 idle。
 * @param {Element} el 元素
 * @returns {void}
 */
export function resetState(el) {
  states.set(el, { status: ElemStatus.IDLE, cancelled: false });
}

/**
 * 设置取消标记。
 * @param {Element} el 元素
 * @param {boolean} cancelled 是否取消
 * @returns {void}
 */
export function setCancelled(el, cancelled) {
  getState(el).cancelled = !!cancelled;
}
