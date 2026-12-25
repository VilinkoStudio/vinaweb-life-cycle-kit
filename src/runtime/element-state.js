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
 * 创建实例级元素状态表。
 * 不同 lifecycle 实例管同一元素时各有独立状态机，避免互相把对方推进到
 * UNMOUNTED 导致 READY 迁移被拒；WeakMap 以元素为键，不阻止 GC。
 * @returns {{ getState: Function, transition: Function, resetState: Function, setCancelled: Function }}
 */
export function createStateStore() {
  const states = new WeakMap();

  function getState(el) {
    let state = states.get(el);
    if (!state) {
      state = { status: ElemStatus.IDLE, cancelled: false };
      states.set(el, state);
    }
    return state;
  }

  function transition(el, next) {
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

  function resetState(el) {
    states.set(el, { status: ElemStatus.IDLE, cancelled: false });
  }

  function setCancelled(el, cancelled) {
    getState(el).cancelled = !!cancelled;
  }

  return { getState, transition, resetState, setCancelled };
}

const defaultStore = createStateStore();
// 元素 -> 最近绑定的实例级状态表，供模块级兼容 API 路由到对应实例。
const storeByEl = new WeakMap();

/**
 * 为元素绑定实例级状态表（由元素管理器在绑定时调用）。
 * @param {Element} el 元素
 * @param {object} store 实例级状态表
 * @returns {void}
 */
export function bindStateStore(el, store) {
  if (el && store) storeByEl.set(el, store);
}

function storeFor(el) {
  return (el && storeByEl.get(el)) || defaultStore;
}

/**
 * 获取元素状态（兼容 API：路由到该元素最近绑定的实例状态表）。
 * @param {Element} el 元素
 * @returns {{ status: string, cancelled: boolean, asyncPromise?: Promise<*> }} 状态
 */
export function getState(el) {
  return storeFor(el).getState(el);
}

/**
 * 校验并执行状态迁移（兼容 API）。
 * @param {Element} el 元素
 * @param {string} next 目标状态
 * @returns {boolean} 是否迁移成功
 */
export function transition(el, next) {
  return storeFor(el).transition(el, next);
}

/**
 * 重置元素状态为 idle（兼容 API）。
 * @param {Element} el 元素
 * @returns {void}
 */
export function resetState(el) {
  storeFor(el).resetState(el);
}

/**
 * 设置取消标记（兼容 API）。
 * @param {Element} el 元素
 * @param {boolean} cancelled 是否取消
 * @returns {void}
 */
export function setCancelled(el, cancelled) {
  storeFor(el).setCancelled(el, cancelled);
}
