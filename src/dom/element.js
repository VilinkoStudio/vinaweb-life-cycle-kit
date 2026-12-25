// 职责：元素生命周期管理

import {
  createStateStore,
  bindStateStore,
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
 *
 * 内存不变量：
 * - bindings/scopes 使用 WeakMap，以 DOM 元素为弱键，避免库长期强引用已脱离文档的元素；
 * - tracked 仅保存 WeakRef(el)，可枚举但不阻止 GC，遍历时清理已回收的引用；
 * - 元素 scope 释放时调用 scope.detach() 从 rootScope.children 移除，
 *   切断「rootScope -> 子 scope -> cleanup 闭包 -> record -> el」的强引用链；
 * - registry 中该元素的 hook 在 scope cleanup 中一并注销。
 * 元素只要仍在 DOM 或仍被外部引用就会保留绑定，因此移除后重新插入仍可 remount。
 *
 * @param {object} lc 生命周期实例
 * @returns {object} 管理器
 */
export function createElementManager(lc) {
  const bindings = new WeakMap();
  const scopes = new WeakMap();
  const tracked = new Set();
  const stateStore = createStateStore(); // 实例级元素状态机，避免跨实例串扰
  const { getState, transition, resetState } = stateStore;
  let observer = null;

  function track(el) {
    if (typeof WeakRef === 'function') tracked.add(new WeakRef(el));
    else tracked.add(el);
  }

  function deref(entry) {
    return typeof WeakRef === 'function' && entry instanceof WeakRef ? entry.deref() : entry;
  }

  /** 遍历仍存活的绑定元素，并顺带回收已被 GC 的 WeakRef。 */
  function forEachBound(fn) {
    for (const entry of tracked) {
      const el = deref(entry);
      if (!el) {
        tracked.delete(entry);
        continue;
      }
      fn(el, bindings.get(el));
    }
  }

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

  /** 将状态机回退到 target 后强制迁移，集中处理 4 处重复的回退逻辑。 */
  function forceTransition(el, target) {
    if (transition(el, target)) return true;
    resetState(el);
    return transition(el, target);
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
        forceTransition(record.el, ElemStatus.UNMOUNTED);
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
      // 从 rootScope.children 移除，切断父级对已释放 scope 的强引用
      scope.detach();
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
    if (tracked.size === 0) {
      releaseObserver();
      return;
    }
    forEachBound((el, record) => {
      if (!record) return;
      const connected = !!el.isConnected;
      if (connected && !record.connected) {
        record.connected = true;
        mountRecord(record);
      } else if (!connected && record.connected) {
        record.connected = false;
        unmountRecord(record);
      }
    });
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
    if (isRemount || status === ElemStatus.ERROR) {
      resetState(el);
    }

    const mountState = getState(el);
    const completeAsync = () => {
      const current = getState(el);
      if (current !== mountState) return;
      if (current.cancelled || current.status !== ElemStatus.ASYNC_PENDING) return;
      transition(el, ElemStatus.READY);
    };

    if (!forceTransition(el, ElemStatus.SYNC_DONE)) return;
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
      forceTransition(el, ElemStatus.UNMOUNTED);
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
    bindStateStore(el, stateStore);
    track(el);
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
    forEachBound((el, record) => {
      if (!record) return;
      if (record.scope) record.scope.dispose();
      unregisterRecordHooks(record);
      // 彻底清除元素到 hook 的映射，避免 reset 后重新绑定时命中旧 record
      // 而把新 hook 追加进旧 hookFns，导致旧副作用被静默重复执行。
      record.hookFns.clear();
      bindings.delete(el);
      scopes.delete(el);
      resetState(el);
      record.connected = false;
      record.active = false;
      record.everMounted = false;
    });
    tracked.clear();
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
