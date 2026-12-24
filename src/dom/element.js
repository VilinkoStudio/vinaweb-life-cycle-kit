// 职责：元素生命周期管理

import {
  getState,
  transition,
  resetState,
  ElemStatus,
} from '../runtime/element-state.js';
import {
  ELEMENT_ONLY,
  DEFERRED_PENDING,
  ON_DEFERRED_SETTLED,
} from '../core/symbols.js';
import { getInternals } from '../core/internals.js';

function normalizeHooks(hooks) {
  const map = new Map();
  const source = typeof hooks === 'function' ? { mount: hooks } : hooks;
  if (!source || typeof source !== 'object') return map;
  for (const [type, value] of Object.entries(source)) {
    const list = Array.isArray(value) ? value : [value];
    const fns = list.filter((fn) => typeof fn === 'function');
    if (fns.length) map.set(type, fns);
  }
  return map;
}

/**
 * 创建元素生命周期管理器。
 * @param {object} lc 生命周期实例
 * @returns {object} 管理器
 */
export function createElementManager(lc) {
  const bindings = new Map();
  const scopes = new Map();
  let observer = null;

  function registerRecordHooks(record) {
    for (const [type, fns] of record.hookFns) {
      for (const fn of fns) {
        const id = getInternals(lc).registry.add(type, fn, {
          ...record.options,
          _element: record.el,
        });
        if (id !== null) record.hookIds.push({ type, id });
      }
    }
  }

  function unregisterRecordHooks(record) {
    for (const { type, id } of record.hookIds) {
      getInternals(lc).registry.remove(type, id);
    }
    record.hookIds = [];
  }

  function ensureScope(record) {
    if (record.scope && !record.scope.disposed) return record.scope;
    const scope = lc.scope().createChild();
    record.scope = scope;
    record.active = true;
    scopes.set(record.el, scope);
    registerRecordHooks(record);
    scope.onCleanup(() => {
      if (
        !record.handlingUnmount &&
        record.everMounted &&
        getState(record.el).status !== ElemStatus.UNMOUNTED
      ) {
        const state = getState(record.el);
        state.cancelled = true;
        if (!transition(record.el, ElemStatus.UNMOUNTED)) {
          resetState(record.el);
          transition(record.el, ElemStatus.UNMOUNTED);
        }
        getState(record.el).cancelled = true;
        getInternals(lc).scheduler.run('unmount', {
          ...record.context,
          el: record.el,
          state: getState(record.el),
        });
      }
      unregisterRecordHooks(record);
      record.active = false;
      record.connected = !!record.el.isConnected;
      if (record.scope === scope) record.scope = null;
      if (scopes.get(record.el) === scope) scopes.delete(record.el);
    });
    return scope;
  }

  function releaseObserver() {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
  }

  function syncConnections() {
    // 所有元素均已解绑时断开观察器，避免对大型 DOM 树的持续开销
    if (bindings.size === 0) {
      releaseObserver();
      return;
    }
    for (const record of bindings.values()) {
      const connected = !!record.el.isConnected;
      if (connected && !record.connected) {
        record.connected = true;
        mountRecord(record);
      } else if (!connected && record.connected) {
        record.connected = false;
        unmountRecord(record);
      }
    }
  }

  function ensureObserver() {
    if (observer) return;
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const target = document.documentElement || document;
    if (!target) return;
    observer = new MutationObserver(syncConnections);
    try {
      observer.observe(target, { childList: true, subtree: true });
    } catch {
      observer = null;
    }
  }

  function mountRecord(record, extraContext = {}) {
    const el = record.el;
    const state = getState(el);
    const status = state.status;
    if (
      status === ElemStatus.SYNC_DONE ||
      status === ElemStatus.ASYNC_PENDING ||
      status === ElemStatus.READY
    ) {
      return;
    }

    const isRemount = record.everMounted || status === ElemStatus.UNMOUNTED;
    if (isRemount) {
      resetState(el);
    } else if (status === ElemStatus.ERROR || status === ElemStatus.UNMOUNTED) {
      resetState(el);
    }

    const mountState = getState(el);
    const completeAsync = () => {
      const current = getState(el);
      if (current !== mountState) return;
      if (current.cancelled || current.status !== ElemStatus.ASYNC_PENDING) return;
      transition(el, ElemStatus.READY);
    };

    if (!transition(el, ElemStatus.SYNC_DONE)) {
      resetState(el);
      if (!transition(el, ElemStatus.SYNC_DONE)) return;
    }
    ensureScope(record);
    record.everMounted = true;

    const mountContext = {
      ...record.context,
      ...extraContext,
      el,
      state: mountState,
      [ON_DEFERRED_SETTLED]: completeAsync,
    };
    getInternals(lc).scheduler.run(isRemount ? 'remount' : 'mount', mountContext);

    if (transition(el, ElemStatus.ASYNC_PENDING)) {
      if (!mountContext[DEFERRED_PENDING]) {
        queueMicrotask(completeAsync);
      }
    }
  }

  function unmountRecord(record) {
    const el = record.el;
    const state = getState(el);
    if (state.status === ElemStatus.UNMOUNTED && !record.active) {
      record.connected = !!el.isConnected;
      return;
    }
    const wasMounted = record.everMounted || state.status !== ElemStatus.IDLE;
    state.cancelled = true;
    if (state.status !== ElemStatus.UNMOUNTED) {
      if (!transition(el, ElemStatus.UNMOUNTED)) {
        resetState(el);
        transition(el, ElemStatus.UNMOUNTED);
      }
    }
    getState(el).cancelled = true;
    if (wasMounted && record.active) {
      getInternals(lc).scheduler.run('unmount', { ...record.context, el, state: getState(el) });
    }
    record.handlingUnmount = true;
    if (record.scope) record.scope.dispose();
    record.handlingUnmount = false;
    record.connected = !!el.isConnected;
  }

  function bind(el, hooks, options = {}) {
    if (!el) return null;
    let record = bindings.get(el);
    if (record) {
      const newHooks = normalizeHooks(hooks);
      let changed = false;
      for (const [type, fns] of newHooks) {
        const existing = record.hookFns.get(type);
        if (existing) {
          for (const fn of fns) {
            if (!existing.includes(fn)) {
              existing.push(fn);
              changed = true;
            }
          }
        } else {
          record.hookFns.set(type, fns.slice());
          changed = true;
        }
      }
      if (changed && record.active) {
        unregisterRecordHooks(record);
        registerRecordHooks(record);
      }
      if (!record.scope || record.scope.disposed) {
        ensureScope(record);
        if (el.isConnected) {
          mountRecord(record);
          record.connected = true;
        }
      }
      return record.scope ?? scopes.get(el) ?? lc.scope();
    }

    const hookFns = normalizeHooks(hooks);
    record = {
      el,
      hookFns,
      options: { ...options },
      hookIds: [],
      scope: null,
      active: false,
      everMounted: false,
      connected: !!el.isConnected,
      handlingUnmount: false,
      context: options?.context ?? {},
    };
    bindings.set(el, record);
    ensureScope(record);
    ensureObserver();

    if (hookFns.has('ready')) {
      lc.runSync('ready', { el, state: getState(el), [ELEMENT_ONLY]: true });
    }
    if (el.isConnected) {
      record.connected = true;
      mountRecord(record);
    }
    return record.scope ?? scopes.get(el) ?? lc.scope();
  }

  function mountElement(el, props) {
    if (!el) return;
    let record = bindings.get(el);
    if (!record) {
      bind(el, {}, props !== undefined ? { context: { props } } : {});
      record = bindings.get(el);
    }
    if (!record) return;
    mountRecord(record, props !== undefined ? { props } : {});
  }

  function updateElement(el, prevProps, nextProps) {
    if (!el) return;
    getInternals(lc).scheduler.run('update', { el, state: getState(el), prevProps, nextProps });
  }

  function unmountElement(el) {
    if (!el) return;
    const record = bindings.get(el);
    if (record) {
      unmountRecord(record);
    } else {
      getInternals(lc).scheduler.run('unmount', { el });
    }
  }

  function reset() {
    releaseObserver();
    for (const record of bindings.values()) {
      if (record.scope) record.scope.dispose();
      resetState(record.el);
      record.connected = false;
      record.active = false;
      record.everMounted = false;
      record.hookIds = [];
    }
    bindings.clear();
    scopes.clear();
  }

  return {
    bind,
    mountElement,
    updateElement,
    unmountElement,
    reset,
    scopeOf(el) {
      return scopes.get(el) ?? null;
    },
  };
}
