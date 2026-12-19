// 职责：自动初始化入口

(function () {
  'use strict';

const HOOK_KINDS = {
  ready: 'sync',
  resourcesLoaded: 'async',
  visibilityChange: 'sync',
  pageHide: 'sync',
  pageRestore: 'sync',
  beforeLeave: 'sync',
  pageUnload: 'sync',

  popoverOpen: 'sync',
  popoverClose: 'sync',
  dialogOpen: 'sync',
  dialogClose: 'sync',
  dialogCancel: 'sync',
  dialogBackdropClick: 'sync',
  topLayerChange: 'sync',
  command: 'sync',

  attributeChanged: 'sync',
  propChanged: 'sync',
  focusIn: 'sync',
  focusOut: 'sync',
  autoFocused: 'sync',
  inertApplied: 'sync',
  inertRemoved: 'sync',
  mediaChanged: 'sync',

  resized: 'sync',
  intersected: 'sync',
  contentRender: 'sync',
  contentUnrender: 'sync',
  patchApplied: 'sync',

  create: 'deferred',
  mount: 'deferred',
  remount: 'deferred',
  unmount: 'deferred',
  update: 'deferred',
  upgraded: 'deferred',

  resourceLoaded: 'async',
  moduleLoaded: 'async',
  idle: 'sync',
  idleTimeout: 'sync',
  beforeTransition: 'deferred',
  transitionUpdate: 'deferred',
  afterTransition: 'deferred',

  taskUserBlocking: 'async',
  taskUserVisible: 'async',
  taskBackground: 'async',
};

const CUSTOM_HOOK_KINDS = {};

const CUSTOM_HOOK_TIMEOUTS = {};

function getHookKind(type) {
  return CUSTOM_HOOK_KINDS[type] ?? HOOK_KINDS[type] ?? 'sync';
}

function defineHookKind(type, kind = 'sync', timeout) {
  CUSTOM_HOOK_KINDS[type] = kind;
  if (typeof timeout === 'number') CUSTOM_HOOK_TIMEOUTS[type] = timeout;
}

function getHookTimeout(type) {
  return CUSTOM_HOOK_TIMEOUTS[type];
}

const marks = new WeakMap();

function hasRun(key, hookId) {
  return marks.get(key)?.has(hookId) === true;
}

function markRun(key, hookId) {
  if (key === null || (typeof key !== 'object' && typeof key !== 'function')) return;
  let set = marks.get(key);
  if (!set) {
    set = new Set();
    marks.set(key, set);
  }
  set.add(hookId);
}

function shouldRunOnce(key, hookId) {
  if (hasRun(key, hookId)) return false;
  markRun(key, hookId);
  return true;
}

function clearMarks(key) {
  marks.delete(key);
}

let defaultOptions = {};

const reportQueue = [];

function configureErrors(options) {
  defaultOptions = options || {};
}

function handleError(err, ctx = {}) {
  const options = ctx.lc?.options ?? ctx.options ?? defaultOptions;
  const payload = {
    type: ctx.type,
    hookId: ctx.hookId,
    element: ctx.element ?? ctx.el,
    meta: ctx.meta,
    fatal: !!ctx.fatal,
    error: err,
  };
  reportQueue.push(payload);
  if (options && typeof options.onError === 'function') {
    try {
      options.onError(err, payload);
    } catch (onErrorErr) {
      if (options.debug && typeof console !== 'undefined') {
        console.error('[lifecycle-kit] onError threw', onErrorErr);
      }
    }
  }
  if (ctx.fatal) throw err;
}

function getReportQueue() {
  return reportQueue;
}

function clearReportQueue() {
  reportQueue.length = 0;
}

let defaultMetricOptions = {};

function configureMetrics(options) {
  defaultMetricOptions = options || {};
}

function emitMetric(metric) {
  const options = metric.lc?.options ?? metric.options ?? defaultMetricOptions;
  const { lc, options: _options, ...payload } = metric;
  if (typeof options.onMetric === 'function') {
    try {
      options.onMetric(payload);
    } catch (err) {
      if (options.debug && typeof console !== 'undefined') {
        console.error('[lifecycle-kit] onMetric threw', err);
      }
    }
  }
  if (options.debug && typeof console !== 'undefined' && typeof console.table === 'function') {
    console.table([
      {
        type: payload.type,
        hookId: payload.hookId,
        cost: payload.cost,
      },
    ]);
  }
}

function createLogger(options = {}) {
  function emit(level, message, meta = {}) {
    if (typeof options.logger === 'function') {
      try {
        options.logger({ level, message, ...meta });
      } catch {
      }
    }
    if (options.debug && typeof console !== 'undefined') {
      const fn = console[level] || console.log;
      if (typeof fn === 'function') fn.call(console, `[lifecycle-kit] ${message}`, meta);
    }
  }

  return {
    debug: (message, meta) => emit('debug', message, meta),
    info: (message, meta) => emit('info', message, meta),
    warn: (message, meta) => emit('warn', message, meta),
    error: (message, meta) => emit('error', message, meta),
    log: (message, meta) => emit('log', message, meta),
  };
}

const UP_TYPES = new Set(['unmount', 'beforeLeave', 'pageUnload']);

function directionFor(type) {
  return UP_TYPES.has(type) ? 'up' : 'down';
}

function sortHooks(hooks, typeOrDirection = 'down') {
  const direction =
    typeOrDirection === 'up' || typeOrDirection === 'down'
      ? typeOrDirection
      : directionFor(typeOrDirection);

  const list = hooks.slice();
  const owners = new Map();
  for (const hook of list) {
    const ownerId = hook.options?.ownerId;
    if (ownerId !== undefined && ownerId !== null) owners.set(ownerId, hook);
  }

  const depthCache = new Map();
  function depthOf(hook, seen = new Set()) {
    if (depthCache.has(hook)) return depthCache.get(hook);
    const parentId = hook.options?.parentId;
    if (parentId === undefined || parentId === null) return 0;
    const parent = owners.get(parentId);
    if (!parent || parent === hook || seen.has(parent)) return 0;
    seen.add(hook);
    const depth = depthOf(parent, seen) + 1;
    depthCache.set(hook, depth);
    return depth;
  }

  const indexed = list.map((hook, index) => ({ hook, index, depth: depthOf(hook) }));
  indexed.sort((a, b) => {
    const pa = a.hook.options?.priority ?? 100;
    const pb = b.hook.options?.priority ?? 100;
    if (pa !== pb) return pa - pb;
    if (a.depth !== b.depth) {
      return direction === 'up' ? b.depth - a.depth : a.depth - b.depth;
    }
    const sa = a.hook.seq ?? a.index;
    const sb = b.hook.seq ?? b.index;
    return sa - sb;
  });

  return indexed.map((entry) => entry.hook);
}

function createRegistry() {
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

function isSSR() {
  return typeof window === 'undefined' || typeof document === 'undefined';
}

function warnSSR(type, logger) {
  if (logger && typeof logger.warn === 'function') {
    logger.warn(`[SSR] hook "${type}" 已注册为 no-op`);
  }
}

const ElemStatus = {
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

function withTimeout(promise, timeout = 0, onTimeout) {
  const source = Promise.resolve(promise);
  if (!timeout || timeout <= 0) return source;
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = globalThis.setTimeout(() => {
      if (settled) return;
      settled = true;
      if (typeof onTimeout === 'function') {
        try {
          onTimeout();
        } catch {
        }
      }
      reject(new Error(`Hook timed out after ${timeout}ms`));
    }, timeout);
    source.then(
      (value) => {
        if (settled) return;
        settled = true;
        globalThis.clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        if (settled) return;
        settled = true;
        globalThis.clearTimeout(timer);
        reject(err);
      },
    );
  });
}

async function runSeries(hooks, context, executor) {
  const results = [];
  for (const hook of hooks) {
    try {
      const result = executor
        ? await executor(hook, context)
        : await hook.fn(context);
      results.push(result);
    } catch (err) {
      const lc = context?.lc ?? hook.options?.lc;
      handleError(err, {
        type: hook.type,
        hookId: hook.id,
        element: context?.el,
        meta: context?.meta,
        fatal: !!hook.options?.fatal,
        lc,
      });
      results.push(undefined);
    }
  }
  return results;
}

async function runParallel(hooks, context, executor) {
  return Promise.all(
    hooks.map(async (hook) => {
      try {
        return executor ? await executor(hook, context) : await hook.fn(context);
      } catch (err) {
        const lc = context?.lc ?? hook.options?.lc;
        handleError(err, {
          type: hook.type,
          hookId: hook.id,
          element: context?.el,
          meta: context?.meta,
          fatal: !!hook.options?.fatal,
          lc,
        });
        return undefined;
      }
    }),
  );
}

function createContract(lc, manager) {
  return {
    async mount(el, props) {
      if (!el) return;
      manager.mountElement(el, props);
    },

    async update(el, prevProps, nextProps) {
      if (!el) return;
      manager.updateElement(el, prevProps, nextProps);
    },

    async unmount(el) {
      if (!el) return;
      manager.unmountElement(el);
    },
  };
}

function emitBridgeEvent(lc, type, context) {
  if (!lc || lc.options?.domEvents === false || lc.options?.ssr) return;
  if (context?.simulated) return;
  const target =
    typeof document !== 'undefined'
      ? document
      : typeof window !== 'undefined'
        ? window
        : null;
  if (!target || typeof target.dispatchEvent !== 'function') return;
  const name = `lc:${type}`;
  try {
    const Ctor = globalThis.CustomEvent;
    let event;
    if (typeof Ctor === 'function') {
      event = new Ctor(name, {
        detail: context,
        bubbles: true,
        composed: true,
      });
    } else if (typeof document !== 'undefined' && typeof document.createEvent === 'function') {
      event = document.createEvent('CustomEvent');
      event.initCustomEvent(name, true, false, context);
    } else {
      return;
    }
    target.dispatchEvent(event);
  } catch {
  }
}

function bindEvents(lc) {
  void lc;
}

function isAsyncFunction(fn) {
  if (typeof fn !== 'function') return false;
  if (fn.constructor?.name === 'AsyncFunction') return true;
  try {
    return /^\s*async\b/.test(Function.prototype.toString.call(fn));
  } catch {
    return false;
  }
}

function isPromise(value) {
  return (
    value !== null &&
    (typeof value === 'object' || typeof value === 'function') &&
    typeof value.then === 'function'
  );
}

function createScheduler(registry, options = {}) {
  const lc = options.lc ?? null;
  const instanceOptions = lc?.options ?? options;
  const logger =
    options.logger && typeof options.logger.warn === 'function'
      ? options.logger
      : createLogger(instanceOptions);

  function now() {
    return globalThis.performance?.now?.() ?? Date.now();
  }

  function timeoutFor(type) {
    return getHookTimeout(type) ?? instanceOptions.hookTimeout ?? 3000;
  }

  function collect(type, context) {
    const hooks = registry.get(type).filter((hook) => {
      const bound = hook.options?._element;
      if (context?._elementOnly) {
        return bound !== undefined && bound !== null && bound === context.el;
      }
      if (bound !== undefined && bound !== null) {
        return context?.el === bound;
      }
      return true;
    });
    return sortHooksByOrder(hooks, directionFor(type));
  }

  function allowOnce(hook, context) {
    if (!hook.options?.once) return true;
    const el = context?.el;
    const key =
      el !== null && el !== undefined &&
      (typeof el === 'object' || typeof el === 'function')
        ? el
        : hook;
    return shouldRunOnce(key, hook.id);
  }

  function report(hook, context, err) {
    handleError(err, {
      type: hook.type,
      hookId: hook.id,
      element: context?.el,
      meta: context?.meta,
      fatal: !!hook.options?.fatal,
      lc,
      options: lc ? undefined : instanceOptions,
    });
  }

  function metric(hook, start, end) {
    emitMetric({
      type: hook.type,
      hookId: hook.id,
      cost: end - start,
      start,
      end,
      lc,
      options: lc ? undefined : instanceOptions,
    });
  }

  function runSync(type, context = {}) {
    const hooks = collect(type, context);
    const results = [];
    if (!hooks.length) emitBridgeEvent(lc, type, context);
    for (const hook of hooks) {
      if (!allowOnce(hook, context)) continue;
      if (isAsyncFunction(hook.fn)) {
        logger.warn(`同步 hook "${type}" 不能是 async 函数，已跳过`, {
          type,
          hookId: hook.id,
        });
        continue;
      }
      const start = now();
      let result;
      let failed = false;
      try {
        result = hook.fn(context);
      } catch (err) {
        failed = true;
        report(hook, context, err);
      }
      const end = now();
      metric(hook, start, end);
      if (
        result !== null &&
        (typeof result === 'object' || typeof result === 'function') &&
        typeof result.then === 'function'
      ) {
        logger.warn(`同步 hook "${type}" 返回了 Promise，结果被忽略`, {
          type,
          hookId: hook.id,
        });
        try {
          result.catch?.((err) => report(hook, context, err));
        } catch {
        }
      } else if (!failed) {
        results.push(result);
      }
      emitBridgeEvent(lc, type, context);
    }
    return results;
  }

  function runDeferred(type, context = {}) {
    const hooks = collect(type, context);
    const results = [];
    const tail = [];
    const timeout = timeoutFor(type);

    if (!hooks.length) {
      emitBridgeEvent(lc, type, context);
      return results;
    }

    for (const hook of hooks) {
      if (!allowOnce(hook, context)) continue;
      const start = now();
      let result;
      let failed = false;
      try {
        result = hook.fn(context);
      } catch (err) {
        failed = true;
        report(hook, context, err);
      }
      if (isPromise(result)) {
        tail.push({ hook, start, promise: result });
      } else {
        const end = now();
        metric(hook, start, end);
        if (!failed) results.push(result);
        emitBridgeEvent(lc, type, context);
      }
    }

    if (tail.length) {
      try {
        context._deferredPending = tail.length;
      } catch {
      }
      queueMicrotask(() => {
        Promise.allSettled(
          tail.map(({ hook, promise }) =>
            withTimeout(promise, timeout, () => {
              logger.warn(`hook "${type}" 超时（${timeout}ms）`, {
                type,
                hookId: hook.id,
              });
            }),
          ),
        ).then((settled) => {
          settled.forEach((outcome, index) => {
            const { hook, start } = tail[index];
            const end = now();
            if (outcome.status === 'rejected') report(hook, context, outcome.reason);
            metric(hook, start, end);
            emitBridgeEvent(lc, type, context);
          });
          if (typeof context._onDeferredSettled === 'function') {
            try {
              context._onDeferredSettled();
            } catch (err) {
              handleError(err, { type, lc });
            }
          }
        });
      });
    } else {
      try {
        context._deferredPending = 0;
      } catch {
      }
      if (typeof context._onDeferredSettled === 'function') {
        try {
          context._onDeferredSettled();
        } catch (err) {
          handleError(err, { type, lc });
        }
      }
    }

    return results;
  }

  function runAsync(type, context = {}) {
    const hooks = collect(type, context).filter((hook) => allowOnce(hook, context));
    const timeout = timeoutFor(type);
    if (!hooks.length) {
      emitBridgeEvent(lc, type, context);
      return Promise.resolve([]);
    }
    return runSeries(hooks, context, async (hook, ctx) => {
      const start = now();
      try {
        const value = await withTimeout(hook.fn(ctx), timeout, () => {
          logger.warn(`hook "${type}" 超时（${timeout}ms）`, {
            type,
            hookId: hook.id,
          });
        });
        const end = now();
        metric(hook, start, end);
        emitBridgeEvent(lc, type, ctx);
        return value;
      } catch (err) {
        const end = now();
        metric(hook, start, end);
        emitBridgeEvent(lc, type, ctx);
        throw err;
      }
    });
  }

  function run(type, context = {}) {
    const kind = getHookKind(type);
    if (kind === 'async') return runAsync(type, context);
    if (kind === 'deferred') return runDeferred(type, context);
    return runSync(type, context);
  }

  function sortHooks(type) {
    return sortHooksByOrder(registry.get(type), directionFor(type));
  }

  return { run, runSync, runAsync, sortHooks, collect };
}

function managedSetTimeout(scope, fn, ms = 0) {
  const lc = scope._lc;
  const id = globalThis.setTimeout(() => {
    try {
      fn();
    } catch (err) {
      handleError(err, { type: 'timer', lc });
    }
  }, ms);
  scope.onCleanup(() => globalThis.clearTimeout(id));
  return id;
}

function managedSetInterval(scope, fn, ms = 0) {
  const lc = scope._lc;
  const id = globalThis.setInterval(() => {
    try {
      fn();
    } catch (err) {
      handleError(err, { type: 'timer', lc });
    }
  }, ms);
  scope.onCleanup(() => globalThis.clearInterval(id));
  return id;
}

function addManagedListener(scope, target, type, fn, options) {
  if (!target || typeof target.addEventListener !== 'function') return;
  const signal = scope.signal;
  if (typeof options === 'boolean') {
    target.addEventListener(type, fn, { capture: options, signal });
    return;
  }
  target.addEventListener(type, fn, { ...(options || {}), signal });
}

function managedFetch(scope, url, options = {}) {
  if (typeof globalThis.fetch !== 'function') {
    return Promise.reject(new Error('fetch is not available in this environment'));
  }
  return globalThis.fetch(url, { ...options, signal: scope.signal });
}

function createScope(lc, parent = null) {
  let disposed = false;
  const controller = new AbortController();
  const cleanups = [];
  const children = [];

  function onCleanup(fn) {
    if (typeof fn !== 'function') return () => {};
    if (disposed) {
      try {
        fn();
      } catch (err) {
        handleError(err, { type: 'cleanup', lc });
      }
      return () => {};
    }
    cleanups.push(fn);
    return () => {
      const index = cleanups.indexOf(fn);
      if (index >= 0) cleanups.splice(index, 1);
    };
  }

  const scope = {
    _lc: lc,
    parent,

    get signal() {
      return controller.signal;
    },

    get disposed() {
      return disposed;
    },

    onCleanup,

    setTimeout(fn, ms) {
      return managedSetTimeout(scope, fn, ms);
    },

    setInterval(fn, ms) {
      return managedSetInterval(scope, fn, ms);
    },

    addEventListener(target, type, fn, options) {
      addManagedListener(scope, target, type, fn, options);
    },

    fetch(url, options) {
      return managedFetch(scope, url, options);
    },

    requestIdleCallback(fn, options = {}) {
      const run = (deadline) => {
        try {
          fn(deadline);
        } catch (err) {
          handleError(err, { type: 'idle', lc });
        }
      };
      const ric =
        typeof globalThis.requestIdleCallback === 'function'
          ? globalThis.requestIdleCallback.bind(globalThis)
          : typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function'
            ? window.requestIdleCallback.bind(window)
            : null;
      if (ric) {
        const id = ric(run, options);
        onCleanup(() => {
          if (typeof globalThis.cancelIdleCallback === 'function') {
            globalThis.cancelIdleCallback(id);
          } else if (
            typeof window !== 'undefined' &&
            typeof window.cancelIdleCallback === 'function'
          ) {
            window.cancelIdleCallback(id);
          }
        });
        return id;
      }
      const id = globalThis.setTimeout(
        () => run({ didTimeout: true, timeRemaining: () => 0 }),
        options?.timeout ?? 1,
      );
      onCleanup(() => globalThis.clearTimeout(id));
      return id;
    },

    postTask(fn, priority = 'user-visible') {
      const scheduler =
        globalThis.scheduler ?? (typeof window !== 'undefined' ? window.scheduler : undefined);
      if (scheduler && typeof scheduler.postTask === 'function') {
        return scheduler.postTask(fn, { priority, signal: controller.signal });
      }
      return new Promise((resolve, reject) => {
        const run = () => {
          try {
            resolve(fn());
          } catch (err) {
            reject(err);
          }
        };
        if (priority === 'user-blocking') queueMicrotask(run);
        else if (priority === 'background') globalThis.setTimeout(run, 0);
        else Promise.resolve().then(run);
      });
    },

    createChild() {
      const child = createScope(lc, scope);
      if (disposed) {
        child.dispose();
      } else {
        children.push(child);
      }
      return child;
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      for (const child of children) {
        try {
          child.dispose();
        } catch (err) {
          handleError(err, { type: 'cleanup', lc });
        }
      }
      children.length = 0;
      try {
        controller.abort();
      } catch (err) {
        handleError(err, { type: 'cleanup', lc });
      }
      const list = cleanups.slice().reverse();
      cleanups.length = 0;
      for (const fn of list) {
        try {
          fn();
        } catch (err) {
          handleError(err, { type: 'cleanup', lc });
        }
      }
    },
  };

  return scope;
}

function bindReady(lc, onReady) {
  const fire = () => {
    if (typeof onReady === 'function') onReady();
  };
  if (typeof document === 'undefined') {
    fire();
    return;
  }
  if (document.readyState === 'loading') {
    lc.scope().addEventListener(document, 'DOMContentLoaded', fire);
    return;
  }
  queueMicrotask(fire);
}

function bindVisibility(lc) {
  if (typeof document === 'undefined') return;
  lc.scope().addEventListener(document, 'visibilitychange', () => {
    const hidden = document.visibilityState === 'hidden';
    lc.run('visibilityChange', { hidden });
    lc.run(hidden ? 'pageHide' : 'pageRestore', { hidden, source: 'visibilitychange' });
  });
}

function bindUnload(lc) {
  if (typeof window === 'undefined') return;
  let leaving = false;

  window.addEventListener('beforeunload', (e) => {
    const results = lc.runSync('beforeLeave', { event: e });
    if (
      results.some((result) => typeof result === 'string' && result) ||
      e.defaultPrevented
    ) {
      e.preventDefault();
      e.returnValue = '';
      return '';
    }
    return undefined;
  });

  window.addEventListener('pagehide', (e) => {
    if (leaving) return;
    leaving = true;
    lc.runSync('pageUnload', { persisted: e.persisted });
    lc.scope().dispose();
  });

  window.addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    leaving = false;
    lc.run('pageRestore', { persisted: true, source: 'pageshow' });
  });
}

const RESOURCE_TAGS = new Set([
  'IMG',
  'SCRIPT',
  'LINK',
  'IFRAME',
  'VIDEO',
  'AUDIO',
  'SOURCE',
]);

const RESOURCE_EVENT_HANDLED = Symbol.for('lifecycle-kit.resourceLoadHandled');

function bindResources(root, lc) {
  if (!root) return;
  const scope = lc.scope();

  scope.addEventListener(
    root,
    'load',
    (e) => {
      const el = e.target;
      if (!el || !RESOURCE_TAGS.has(el.tagName)) return;
      if (e[RESOURCE_EVENT_HANDLED]) return;
      e[RESOURCE_EVENT_HANDLED] = true;
      lc.run('resourceLoaded', {
        el,
        type: el.tagName.toLowerCase(),
        url: el.currentSrc || el.src || el.href || '',
      });
    },
    true,
  );

  if (typeof window !== 'undefined') {
    scope.addEventListener(window, 'load', (e) => {
      lc.run('resourcesLoaded', { event: e });
    });
  }

  if (typeof document !== 'undefined' && document.readyState === 'complete') {
    queueMicrotask(() => lc.run('resourcesLoaded', { readyState: document.readyState }));
  }
}

function waitForUpgrade(tagName, lc) {
  const ce =
    globalThis.customElements ??
    (typeof window !== 'undefined' ? window.customElements : undefined);
  if (!ce || typeof ce.whenDefined !== 'function') {
    return Promise.resolve();
  }
  const promise = ce.whenDefined(tagName);
  promise.then(() => lc.run('upgraded', { tagName }));
  return promise;
}

function bindUpgrade(root, lc) {
  if (!root) return;
  const ce =
    globalThis.customElements ??
    (typeof window !== 'undefined' ? window.customElements : undefined);
  if (!ce) return;
  const handle = (el) => {
    if (!el || !el.localName || !el.localName.includes('-')) return;
    if (typeof ce.get === 'function' && ce.get(el.localName)) return;
    waitForUpgrade(el.localName, lc);
  };
  if (root.nodeType === 1) handle(root);
  if (typeof root.querySelectorAll !== 'function') return;
  try {
    root.querySelectorAll(':not(:defined)').forEach(handle);
  } catch {
    try {
      root.querySelectorAll('*').forEach(handle);
    } catch {
    }
  }
}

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

function createElementManager(lc) {
  const bindings = new Map();
  const scopes = new Map();
  let observer = null;

  function registerRecordHooks(record) {
    for (const [type, fns] of record.hookFns) {
      for (const fn of fns) {
        const id = lc._registry.add(type, fn, {
          ...record.options,
          _element: record.el,
        });
        if (id !== null) record.hookIds.push({ type, id });
      }
    }
  }

  function unregisterRecordHooks(record) {
    for (const { type, id } of record.hookIds) {
      lc._registry.remove(type, id);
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
        lc._scheduler.run('unmount', {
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

  function syncConnections() {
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
      _onDeferredSettled: completeAsync,
    };
    lc._scheduler.run(isRemount ? 'remount' : 'mount', mountContext);

    if (transition(el, ElemStatus.ASYNC_PENDING)) {
      if (!mountContext._deferredPending) {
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
      lc._scheduler.run('unmount', { ...record.context, el, state: getState(el) });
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
      if (newHooks.size && record.hookFns.size === 0) {
        record.hookFns = newHooks;
        if (record.active) registerRecordHooks(record);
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
      lc.runSync('ready', { el, state: getState(el), _elementOnly: true });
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
    lc._scheduler.run('update', { el, state: getState(el), prevProps, nextProps });
  }

  function unmountElement(el) {
    if (!el) return;
    const record = bindings.get(el);
    if (record) {
      unmountRecord(record);
    } else {
      lc._scheduler.run('unmount', { el });
    }
  }

  function reset() {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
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

function applyInertBackground(topEl, lc) {
  if (typeof document === 'undefined' || !document.body) return;
  [...document.body.children].forEach((el) => {
    if (el === topEl || el.hasAttribute('inert')) return;
    el.setAttribute('inert', '');
    el._lcInertBy = topEl;
    lc.run('inertApplied', { el, by: topEl });
  });
}

function removeInertBackground(topEl, lc) {
  if (typeof document === 'undefined') return;
  document.querySelectorAll('[inert]').forEach((el) => {
    if (el._lcInertBy !== topEl) return;
    el.removeAttribute('inert');
    delete el._lcInertBy;
    lc.run('inertRemoved', { el, by: topEl });
  });
}

function bindFocus(lc) {
  if (typeof document === 'undefined') return;
  const scope = lc.scope();

  scope.addEventListener(
    document,
    'focusin',
    (e) => {
      lc.run('focusIn', { el: e.target });
    },
    true,
  );

  scope.addEventListener(
    document,
    'focusout',
    (e) => {
      lc.run('focusOut', { el: e.target, related: e.relatedTarget });
    },
    true,
  );

  if (typeof MutationObserver === 'undefined') return;
  const mo = new MutationObserver((muts) => {
    for (const mutation of muts) {
      mutation.addedNodes.forEach((node) => {
        if (node.nodeType !== 1) return;
        const auto = node.matches?.('[autofocus]')
          ? node
          : node.querySelector?.('[autofocus]');
        if (auto) {
          queueMicrotask(() => lc.run('autoFocused', { el: auto }));
        }
      });
    }
  });
  const target = document.body || document.documentElement;
  if (target) mo.observe(target, { childList: true, subtree: true });
  scope.onCleanup(() => mo.disconnect());
}

function bindPopover(root, lc) {
  if (!root) return;
  lc.scope().addEventListener(
    root,
    'toggle',
    (e) => {
      const el = e.target;
      if (!el || typeof el.hasAttribute !== 'function' || !el.hasAttribute('popover')) return;
      const open =
        e.newState === 'open' ||
        (e.newState === undefined && el.matches?.(':popover-open'));
      const type = open ? 'popoverOpen' : 'popoverClose';
      lc.run(type, {
        el,
        state: e.newState ?? (open ? 'open' : 'closed'),
        source: e.source,
        event: e,
      });
      if (open) applyInertBackground(el, lc);
      else removeInertBackground(el, lc);
    },
    true,
  );
}

function isModal(el) {
  try {
    return typeof el.matches === 'function' && el.matches(':modal');
  } catch {
    return false;
  }
}

function bindDialog(root, lc) {
  if (!root) return;
  const scope = lc.scope();
  const opened = new WeakSet();

  function notifyOpen(el, event) {
    if (opened.has(el)) return;
    opened.add(el);
    lc.run('dialogOpen', { el, event });
    if (isModal(el)) applyInertBackground(el, lc);
  }

  scope.addEventListener(
    root,
    'toggle',
    (e) => {
      const el = e.target;
      if (!el || el.tagName !== 'DIALOG') return;
      if (e.newState === 'open') {
        notifyOpen(el, e);
      } else {
        opened.delete(el);
        removeInertBackground(el, lc);
      }
    },
    true,
  );

  scope.addEventListener(
    root,
    'close',
    (e) => {
      const el = e.target;
      if (!el || el.tagName !== 'DIALOG') return;
      lc.run('dialogClose', { el, returnValue: el.returnValue, event: e });
      opened.delete(el);
      removeInertBackground(el, lc);
    },
    true,
  );

  scope.addEventListener(
    root,
    'cancel',
    (e) => {
      const el = e.target;
      if (!el || el.tagName !== 'DIALOG') return;
      const results = lc.runSync('dialogCancel', { el, event: e });
      if (results.some((result) => result === true)) e.preventDefault();
    },
    true,
  );

  scope.addEventListener(
    root,
    'click',
    (e) => {
      const el = e.target;
      if (!el || el.tagName !== 'DIALOG') return;
      lc.run('dialogBackdropClick', { el, event: e });
    },
    true,
  );

  if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
    const mo = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        const el = mutation.target;
        if (!el || el.tagName !== 'DIALOG') continue;
        if (el.hasAttribute('open')) notifyOpen(el, null);
        else opened.delete(el);
      }
    });
    try {
      mo.observe(document.documentElement || document, {
        subtree: true,
        attributes: true,
        attributeFilter: ['open'],
      });
      scope.onCleanup(() => mo.disconnect());
    } catch {
    }
  }
}

function bindCommand(root, lc) {
  if (!root) return;
  lc.scope().addEventListener(
    root,
    'click',
    (e) => {
      const btn = e.target?.closest?.('button[command], [command]');
      if (!btn) return;
      const commandFor =
        btn.getAttribute('commandfor') ?? btn.getAttribute('commandFor');
      const doc = btn.ownerDocument ?? (typeof document !== 'undefined' ? document : null);
      lc.run('command', {
        el: btn,
        command: btn.getAttribute('command'),
        target: commandFor && doc ? doc.getElementById(commandFor) : null,
        event: e,
      });
    },
    true,
  );
}

function scheduleIdle(lc, fn, options = {}) {
  const scope = lc.scope();
  const run = (deadline) => {
    lc.run('idle', { deadline, fn });
    try {
      if (typeof fn === 'function') fn(deadline);
    } catch (err) {
      handleError(err, { type: 'idle', lc });
    }
  };

  const ric =
    typeof globalThis.requestIdleCallback === 'function'
      ? globalThis.requestIdleCallback.bind(globalThis)
      : typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function'
        ? window.requestIdleCallback.bind(window)
        : null;
  if (ric) {
    const id = ric(run, options);
    scope.onCleanup(() => {
      if (typeof globalThis.cancelIdleCallback === 'function') {
        globalThis.cancelIdleCallback(id);
      } else if (typeof window !== 'undefined' && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(id);
      }
    });
    return id;
  }

  const id = globalThis.setTimeout(
    () => run({ didTimeout: true, timeRemaining: () => 0 }),
    options?.timeout ?? 1,
  );
  scope.onCleanup(() => globalThis.clearTimeout(id));
  return id;
}

const TYPE_MAP = {
  'user-blocking': 'taskUserBlocking',
  'user-visible': 'taskUserVisible',
  background: 'taskBackground',
};

function postTask(lc, fn, priority = 'user-visible') {
  const type = TYPE_MAP[priority] ?? 'taskUserVisible';
  const scheduler =
    globalThis.scheduler ?? (typeof window !== 'undefined' ? window.scheduler : undefined);

  if (scheduler && typeof scheduler.postTask === 'function') {
    const controller = new AbortController();
    lc.scope().onCleanup(() => controller.abort());
    return scheduler.postTask(
      (arg) => {
        lc.run(type, { arg, priority });
        return fn(arg);
      },
      { priority, signal: controller.signal },
    );
  }

  const schedule =
    priority === 'user-blocking'
      ? (cb) => queueMicrotask(cb)
      : priority === 'background'
        ? (cb) => globalThis.setTimeout(cb, 0)
        : (cb) => Promise.resolve().then(cb);

  return new Promise((resolve, reject) => {
    schedule(() => {
      try {
        lc.run(type, { priority });
        Promise.resolve(fn()).then(resolve, reject);
      } catch (err) {
        reject(err);
      }
    });
  });
}

const proxyMap = new WeakMap();

function createPropProxy(el, lc) {
  if (proxyMap.has(el)) return proxyMap.get(el);

  const target = {};
  const pending = new Map();
  let scheduled = false;

  const flush = () => {
    scheduled = false;
    const entries = [...pending.entries()];
    pending.clear();
    for (const [key, change] of entries) {
      if (Object.is(change.oldValue, change.newValue)) continue;
      lc.run('propChanged', {
        el,
        prop: key,
        oldValue: change.oldValue,
        newValue: change.newValue,
      });
    }
  };

  const proxy = new Proxy(target, {
    set(t, key, value) {
      const oldValue = t[key];
      if (Object.is(oldValue, value)) return true;
      t[key] = value;
      const existing = pending.get(key);
      if (existing) {
        existing.newValue = value;
      } else {
        pending.set(key, { oldValue, newValue: value });
      }
      if (!scheduled) {
        scheduled = true;
        queueMicrotask(flush);
      }
      return true;
    },
    get(t, key) {
      return t[key];
    },
  });

  proxyMap.set(el, proxy);
  return proxy;
}

function getPropProxy(el) {
  return proxyMap.get(el);
}

function observeResize(el, lc) {
  if (typeof ResizeObserver === 'undefined') return null;
  const scope = lc.scopeOf(el) ?? lc.scope();
  const ro = new ResizeObserver((entries) => {
    lc.run('resized', { el, entries });
  });
  ro.observe(el);
  scope.onCleanup(() => ro.disconnect());
  return ro;
}

function observeIntersection(el, lc, options) {
  if (typeof IntersectionObserver === 'undefined') return null;
  const scope = lc.scopeOf(el) ?? lc.scope();
  const io = new IntersectionObserver((entries) => {
    lc.run('intersected', { el, entries });
  }, options);
  io.observe(el);
  scope.onCleanup(() => io.disconnect());
  return io;
}

let policy = null;
let initialized = false;

function getPolicy() {
  if (initialized) return policy;
  if (
    typeof window !== 'undefined' &&
    window.trustedTypes &&
    typeof window.trustedTypes.createPolicy === 'function'
  ) {
    initialized = true;
    try {
      policy = window.trustedTypes.createPolicy('lifecycle-kit', {
        createHTML: (s) => s,
        createScriptURL: (s) => s,
      });
    } catch {
      policy = null;
    }
  }
  return policy;
}

function getTrustedTypesPolicy() {
  return getPolicy();
}

function safeHTML(scope, el, html) {
  if (!el) return;
  const currentPolicy = getPolicy();
  const content = currentPolicy ? currentPolicy.createHTML(String(html)) : String(html);
  el.innerHTML = content;
  if (scope && typeof scope.onCleanup === 'function') {
    scope.onCleanup(() => {
      const p = getPolicy();
      el.innerHTML = p ? p.createHTML('') : '';
    });
  }
}

function safeSetAttribute(scope, el, name, value) {
  if (!el) return;
  el.setAttribute(name, value);
  if (scope && typeof scope.onCleanup === 'function') {
    scope.onCleanup(() => el.removeAttribute(name));
  }
}

const LAZY_RESOURCE_EVENT_HANDLED = Symbol.for('lifecycle-kit.resourceLoadHandled');

function bindLazy(root, lc) {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  lc.scope().addEventListener(
    root,
    'load',
    (e) => {
      const el = e.target;
      if (!el || typeof el.getAttribute !== 'function') return;
      if (el.getAttribute('loading') !== 'lazy') return;
      if (el.tagName !== 'IMG' && el.tagName !== 'IFRAME') return;
      if (e[LAZY_RESOURCE_EVENT_HANDLED]) return;
      e[LAZY_RESOURCE_EVENT_HANDLED] = true;
      lc.run('resourceLoaded', { el, type: el.tagName.toLowerCase() });
    },
    true,
  );
  root.querySelectorAll('img[loading="lazy"], iframe[loading="lazy"]').forEach((el) => {
    if (el.tagName === 'IMG' && el.complete) return;
    const scope = lc.scopeOf(el) ?? lc.scope();
    scope.addEventListener(
      el,
      'load',
      (e) => {
        if (e?.[LAZY_RESOURCE_EVENT_HANDLED]) return;
        if (e) e[LAZY_RESOURCE_EVENT_HANDLED] = true;
        lc.run('resourceLoaded', { el, type: el.tagName.toLowerCase() });
      },
      { once: true },
    );
  });
}

function bindPicture(root, lc) {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
  root.querySelectorAll('picture source').forEach((source) => {
    const media = source.getAttribute('media');
    if (!media) return;
    const mql = window.matchMedia(media);
    const handler = (e) => lc.run('mediaChanged', { media, matches: e.matches, source });
    const scope = lc.scopeOf(source) ?? lc.scope();
    if (typeof mql.addEventListener === 'function') {
      scope.addEventListener(mql, 'change', handler);
    } else if (typeof mql.addListener === 'function') {
      mql.addListener(handler);
      scope.onCleanup(() => mql.removeListener(handler));
    }
  });
}

function preloadModule(url, lc) {
  if (typeof document === 'undefined') return null;
  const link = document.createElement('link');
  link.rel = 'modulepreload';
  link.href = url;
  const scope = lc.scope();
  scope.addEventListener(link, 'load', () => lc.run('moduleLoaded', { url }));
  document.head.appendChild(link);
  scope.onCleanup(() => link.remove?.());
  return link;
}

function importModule(url, lc) {
  return import(/* @vite-ignore */ url).then((module) => {
    lc.run('moduleLoaded', { url, module });
    return module;
  });
}

function bindStreaming(root, lc) {
  if (!root || typeof MutationObserver === 'undefined') return;
  const mo = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      mutation.addedNodes.forEach((node) => {
        if (node.nodeType !== 1) return;
        if (node.hasAttribute?.('data-patch')) {
          lc.run('patchApplied', { el: node });
        }
        node.querySelectorAll?.('[data-patch]').forEach((el) => {
          lc.run('patchApplied', { el });
        });
      });
    }
  });
  mo.observe(root, { childList: true, subtree: true });
  lc.scope().onCleanup(() => mo.disconnect());
}

function bindContentVis(root, lc) {
  if (!root || typeof IntersectionObserver === 'undefined') return;
  if (typeof root.querySelectorAll !== 'function') return;
  const io = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      const el = entry.target;
      if (entry.isIntersecting) lc.run('contentRender', { el, entry });
      else lc.run('contentUnrender', { el, entry });
    });
  });
  const selector = '[style*="content-visibility"], .content-vis';
  if (root.nodeType === 1 && root.matches?.(selector)) io.observe(root);
  root.querySelectorAll(selector).forEach((el) => io.observe(el));
  lc.scope().onCleanup(() => io.disconnect());
}

function bindViewTransition(lc) {
  lc.viewTransition = async function viewTransition(updateFn) {
    const doc = typeof document !== 'undefined' ? document : null;
    if (!doc || typeof doc.startViewTransition !== 'function') {
      lc.run('beforeTransition', { updateFn });
      const result = await updateFn();
      lc.run('transitionUpdate', { updateFn, result });
      lc.run('afterTransition', { updateFn });
      return result;
    }

    const transition = doc.startViewTransition(async () => {
      lc.run('beforeTransition', { updateFn });
      const result = await updateFn();
      lc.run('transitionUpdate', { updateFn, result });
      return result;
    });
    await transition.finished;
    lc.run('afterTransition', { updateFn });
    return transition;
  };
  return lc.viewTransition;
}

const SELECTOR = [
  '[data-lc-ready]',
  '[data-lc-mount]',
  '[data-lc-unmount]',
  '[data-lc-popover]',
  '[data-lc-dialog]',
  '[data-lc-command]',
  '[data-lc-lazy]',
  '[data-lc-visibility]',
  '[data-lc-before-leave]',
].join(',');

const boundByLc = new WeakMap();

const GLOBAL_DECLARATIVE_TYPES = new Set([
  'visibilityChange',
  'beforeLeave',
  'pageHide',
  'pageRestore',
]);

function getBoundSet(lc) {
  let set = boundByLc.get(lc);
  if (!set) {
    set = new WeakSet();
    boundByLc.set(lc, set);
  }
  return set;
}

function resolveRef(name, root) {
  if (typeof name !== 'string') return undefined;
  let path = name.trim();
  if (!path) return undefined;
  if (path.startsWith('window.')) path = path.slice('window.'.length);
  let current =
    root ?? (typeof window !== 'undefined' ? window : globalThis);
  for (const part of path.split('.')) {
    if (current === null || current === undefined) return undefined;
    current = current[part];
  }
  return current;
}

function pickFunction(obj, keys) {
  if (!obj) return undefined;
  for (const key of keys) {
    if (typeof obj[key] === 'function') return obj[key];
  }
  return undefined;
}

function readDeclarativeHooks(el) {
  if (!el || typeof el.getAttribute !== 'function') return null;
  const hooks = {};

  const add = (type, fn) => {
    if (typeof fn === 'function') hooks[type] = fn;
  };

  const simple = (attr, type) => {
    const value = el.getAttribute(attr);
    if (value === null || value === '') return;
    add(type, resolveRef(value));
  };

  simple('data-lc-ready', 'ready');
  simple('data-lc-mount', 'mount');
  simple('data-lc-unmount', 'unmount');
  simple('data-lc-command', 'command');
  simple('data-lc-lazy', 'resourceLoaded');
  simple('data-lc-visibility', 'visibilityChange');
  simple('data-lc-before-leave', 'beforeLeave');

  const popoverValue = el.getAttribute('data-lc-popover');
  if (popoverValue) {
    const ref = resolveRef(popoverValue);
    if (typeof ref === 'function') {
      add('popoverOpen', ref);
    } else if (ref) {
      add('popoverOpen', pickFunction(ref, ['popoverOpen', 'open', 'show']));
      add('popoverClose', pickFunction(ref, ['popoverClose', 'close', 'hide']));
    }
  }

  const dialogValue = el.getAttribute('data-lc-dialog');
  if (dialogValue) {
    const ref = resolveRef(dialogValue);
    if (typeof ref === 'function') {
      add('dialogOpen', ref);
    } else if (ref) {
      add('dialogOpen', pickFunction(ref, ['dialogOpen', 'open', 'show']));
      add('dialogClose', pickFunction(ref, ['dialogClose', 'close', 'hide']));
      add('dialogCancel', pickFunction(ref, ['dialogCancel', 'cancel']));
    }
  }

  const options = {};
  if (el.getAttribute('data-lc-once') === 'true') options.once = true;
  const priority = el.getAttribute('data-lc-priority');
  if (priority !== null && priority !== '') {
    const parsed = Number(priority);
    if (Number.isFinite(parsed)) options.priority = parsed;
  }

  if (!Object.keys(hooks).length) {
    if (!options.once && options.priority === undefined) return null;
  }
  return { hooks, options };
}

function scanDeclarative(root, lc) {
  if (!root || typeof lc?.element !== 'function') return;
  const nodes = [];
  if (root.nodeType === 1 && typeof root.matches === 'function' && root.matches(SELECTOR)) {
    nodes.push(root);
  }
  if (typeof root.querySelectorAll === 'function') {
    root.querySelectorAll(SELECTOR).forEach((el) => nodes.push(el));
  }

  const bound = getBoundSet(lc);
  for (const el of nodes) {
    if (bound.has(el)) continue;
    const parsed = readDeclarativeHooks(el);
    if (!parsed) continue;
    bound.add(el);
    const localHooks = {};
    for (const [type, fn] of Object.entries(parsed.hooks)) {
      if (GLOBAL_DECLARATIVE_TYPES.has(type)) {
        lc.on(type, fn, parsed.options);
      } else {
        localHooks[type] = fn;
      }
    }
    if (Object.keys(localHooks).length) {
      lc.element(el, localHooks, parsed.options);
    }
  }
}

function resetDeclarative(lc) {
  boundByLc.set(lc, new WeakSet());
}

function createBoot(lc) {
  let booted = false;
  let readyFired = false;
  let observer = null;

  function bindNative() {
    if (typeof document === 'undefined') return;
    bindPopover(document, lc);
    bindDialog(document, lc);
    bindCommand(document, lc);
    bindUnload(lc);
    bindFocus(lc);
    bindStreaming(document, lc);
    bindContentVis(document, lc);
    bindLazy(document, lc);
    bindPicture(document, lc);
    bindResources(document, lc);
    bindVisibility(lc);
    bindViewTransition(lc);
    bindEvents(lc);
  }

  function handleReady() {
    if (readyFired) return;
    readyFired = true;
    lc.runSync('ready', {});
    if (typeof document !== 'undefined') {
      scanDeclarative(document, lc);
      bindUpgrade(document, lc);
    }
  }

  function observeDeclarative() {
    if (observer || typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
      return;
    }
    const target = document.documentElement || document;
    if (!target) return;
    observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        mutation.addedNodes.forEach((node) => {
          if (node.nodeType === 1 || node.nodeType === 11) {
            scanDeclarative(node, lc);
            bindUpgrade(node, lc);
          }
        });
      }
    });
    try {
      observer.observe(target, { childList: true, subtree: true });
    } catch {
      observer = null;
    }
  }

  function boot(root) {
    if (lc.options?.ssr || typeof document === 'undefined') return;
    if (!booted) {
      booted = true;
      bindNative();
      observeDeclarative();
      scanDeclarative(document, lc);
      if (document.readyState === 'loading') {
        bindReady(lc, handleReady);
      } else {
        handleReady();
      }
    }
    if (root !== undefined && root !== null) scanDeclarative(root, lc);
  }

  function reset() {
    booted = false;
    readyFired = false;
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    resetDeclarative(lc);
  }

  return {
    boot,
    reset,
    isReadyFired() {
      return readyFired;
    },
  };
}

const VERSION = '0.1.0';

function createLifecycle(userOptions = {}) {
  const deferBoot = !!userOptions._deferBoot;
  const detectedSSR = isSSR();
  const options = {
    debug: false,
    ssr: detectedSSR,
    autoBoot: true,
    hookTimeout: 3000,
    domEvents: true,
    ...userOptions,
  };
  options.ssr = userOptions.ssr === undefined ? detectedSSR : !!userOptions.ssr;
  options.autoBoot = userOptions.autoBoot === undefined ? true : !!userOptions.autoBoot;
  options.domEvents = userOptions.domEvents === undefined ? true : !!userOptions.domEvents;
  delete options._deferBoot;

  const logger = createLogger(options);
  configureErrors(options);
  configureMetrics(options);
  const registry = createRegistry();
  let rootScope = null;
  let manager = null;
  let contract = null;
  let bootState = null;

  function root() {
    if (!rootScope) rootScope = createScope(lc, null);
    return rootScope;
  }

  function invokeReady(fn, ctx, hookOptions = {}) {
    if (isAsyncFunction(fn)) {
      logger.warn('同步 hook "ready" 不能是 async 函数，已跳过', { type: 'ready' });
      return;
    }
    try {
      fn(ctx);
    } catch (err) {
      handleError(err, {
        type: 'ready',
        meta: ctx,
        fatal: !!hookOptions.fatal,
        lc,
      });
    }
  }

  function on(type, fn, hookOptions = {}) {
    if (typeof type !== 'string' || typeof fn !== 'function') return () => {};

    if (options.ssr) {
      if (type === 'ready') {
        invokeReady(fn, { ssr: true, phase: 'ready' }, hookOptions);
        return () => {};
      }
      if (Object.prototype.hasOwnProperty.call(HOOK_KINDS, type)) {
        warnSSR(type, logger);
        return () => {};
      }
    }

    if (type === 'ready' && bootState?.isReadyFired?.()) {
      invokeReady(fn, { phase: 'ready', late: true }, hookOptions);
      return () => {};
    }

    const id = registry.add(type, fn, hookOptions);
    return () => {
      if (id !== null) registry.remove(type, id);
    };
  }

  function once(type, fn, hookOptions = {}) {
    return on(type, fn, { ...hookOptions, once: true });
  }

  function register(hooksMap, hookOptions = {}) {
    if (!hooksMap || typeof hooksMap !== 'object') return;
    for (const [type, value] of Object.entries(hooksMap)) {
      const list = Array.isArray(value) ? value : [value];
      for (const fn of list) {
        if (typeof fn === 'function') on(type, fn, hookOptions);
      }
    }
  }

  function namespace(name, hooks) {
    const target = typeof window !== 'undefined' ? window : globalThis;
    if (target && name) target[name] = hooks;
    return hooks;
  }

  function defineHook(type, definition = {}) {
    defineHookKind(type, definition.kind ?? 'sync', definition.timeout);
  }

  function element(el, hooks, elementOptions = {}) {
    if (!el) return root().createChild();
    if (options.ssr) {
      warnSSR('element', logger);
      return root().createChild();
    }
    return manager.bind(el, hooks, elementOptions);
  }

  function scopeOf(el) {
    return manager ? manager.scopeOf(el) : null;
  }

  function props(el) {
    return createPropProxy(el, lc);
  }

  function scope(parent) {
    if (parent && typeof parent.createChild === 'function') return parent.createChild();
    return root();
  }

  function mount(el, targetProps) {
    return contract.mount(el, targetProps);
  }

  function update(el, prevProps, nextProps) {
    return contract.update(el, prevProps, nextProps);
  }

  function unmount(el) {
    return contract.unmount(el);
  }

  function run(type, context = {}) {
    return lc._scheduler.run(type, context);
  }

  function runSync(type, context = {}) {
    return lc._scheduler.runSync(type, context);
  }

  function simulate(type, context = {}) {
    return lc._scheduler.run(type, { ...context, simulated: true });
  }

  function safeHTML(targetScope, el, html) {
    safeHTMLImpl(targetScope ?? root(), el, html);
  }

  function safeSetAttribute(targetScope, el, name, value) {
    safeSetAttributeImpl(targetScope ?? root(), el, name, value);
  }

  function boot(bootRoot) {
    bootState?.boot(bootRoot);
  }

  function reset() {
    if (manager) manager.reset();
    if (rootScope) rootScope.dispose();
    if (bootState) bootState.reset();
    registry.clear();
    rootScope = createScope(lc, null);
    if (options.autoBoot && !options.ssr) bootState?.boot();
  }

  const lc = {
    version: VERSION,
    options,
    _registry: registry,
    _scheduler: null,
    _logger: logger,
    on,
    once,
    register,
    namespace,
    defineHook,
    element,
    scopeOf,
    props,
    scope,
    mount,
    update,
    unmount,
    run,
    runSync,
    simulate,
    viewTransition: null,
    safeHTML,
    safeSetAttribute,
    boot,
    reset,
  };

  rootScope = createScope(lc, null);
  lc._scheduler = createScheduler(registry, { lc, logger });
  manager = createElementManager(lc);
  contract = createContract(lc, manager);
  bootState = createBoot(lc);
  bindViewTransition(lc);

  if (!options.ssr && options.autoBoot && !deferBoot) {
    bootState.boot();
  }

  return lc;
}

const singleton = createLifecycle({ _deferBoot: true });

singleton.createLifecycle = createLifecycle;
singleton.VERSION = VERSION;

function installGlobal(
  target = typeof window !== 'undefined' ? window : globalThis,
  instance = singleton,
) {
  if (!target) return instance;
  target.LC = instance;
  target.LifecycleKit = instance;
  return instance;
}

if (typeof window !== 'undefined') {
  installGlobal(window);
  singleton.boot();
}
})();
