/* lifecycle-kit 自动安装脚本（由 src/ 构建生成，请勿手动编辑） */
var LifecycleKit = (function () {
  'use strict';

  // 职责：hook 注册表

  /**
   * 创建 hook 注册表。
   * @returns {object} Registry
   */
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

  // 职责：hook kind 映射

  /**
   * 内置 hook 类型 -> 执行 kind 映射。
   * @type {Record<string, 'sync' | 'deferred' | 'async'>}
   */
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
    beforeTransition: 'async',
    transitionUpdate: 'deferred',
    afterTransition: 'deferred',

    taskUserBlocking: 'async',
    taskUserVisible: 'async',
    taskBackground: 'async',
  };

  /** 用户通过 defineHook 注册的自定义 kind。 */
  const CUSTOM_HOOK_KINDS = {};

  /** 用户通过 defineHook 注册的自定义超时。 */
  const CUSTOM_HOOK_TIMEOUTS = {};

  /**
   * 读取 hook 的 kind。
   * @param {string} type hook 类型
   * @returns {'sync'|'deferred'|'async'} 执行 kind
   */
  function getHookKind(type) {
    return CUSTOM_HOOK_KINDS[type] ?? HOOK_KINDS[type] ?? 'sync';
  }

  /**
   * 定义 hook 类型。
   * @param {string} type hook 类型
   * @param {'sync'|'deferred'|'async'} [kind='sync'] 执行 kind
   * @param {number} [timeout] 异步超时
   * @returns {void}
   */
  function defineHookKind(type, kind = 'sync', timeout) {
    CUSTOM_HOOK_KINDS[type] = kind;
    if (typeof timeout === 'number') CUSTOM_HOOK_TIMEOUTS[type] = timeout;
  }

  /**
   * 读取自定义 hook 超时。
   * @param {string} type hook 类型
   * @returns {number|undefined} 超时毫秒数
   */
  function getHookTimeout(type) {
    return CUSTOM_HOOK_TIMEOUTS[type];
  }

  // 职责：hook 排序

  const UP_TYPES = new Set(['unmount', 'beforeLeave', 'pageUnload']);

  /**
   * 根据 hook 类型决定父子方向。
   * @param {string} type hook 类型
   * @returns {'up'|'down'} 方向
   */
  function directionFor(type) {
    return UP_TYPES.has(type) ? 'up' : 'down';
  }

  /**
   * 排序 hook。
   * @param {Array<object>} hooks hook 列表
   * @param {string} [typeOrDirection='down'] hook 类型或 'up'/'down'
   * @returns {Array<object>} 新数组
   */
  function sortHooks(hooks, typeOrDirection = 'down') {
    const direction =
      typeOrDirection === 'up' || typeOrDirection === 'down'
        ? typeOrDirection
        : directionFor(typeOrDirection);

    const list = hooks.slice();
    const owners = new Map();
    for (const hook of list) {
      const ownerId = hook.options?.ownerId;
      if (ownerId === undefined || ownerId === null) continue;
      const group = owners.get(ownerId);
      if (group) group.push(hook);
      else owners.set(ownerId, [hook]);
    }

    // 迭代式深度计算：显式栈 + 三色标记（1=访问中，2=已完成），
    // 避免长父子链递归导致栈溢出，并用 scheduled 去重消除重复入栈与 per-call Set 分配。
    // 每个节点只展开一次，整体复杂度 O(V+E)，遇环自动跳过环边。
    const depths = new Map();
    const color = new Map();
    const scheduled = new Set();

    function parentsOf(hook) {
      const parentId = hook.options?.parentId;
      if (parentId === undefined || parentId === null) return [];
      return owners.get(parentId) ?? [];
    }

    for (const root of list) {
      if (color.get(root) === 2) continue;
      scheduled.add(root);
      const stack = [{ node: root, expanded: false }];
      while (stack.length) {
        const frame = stack[stack.length - 1];
        const node = frame.node;
        if (frame.expanded) {
          let depth = 0;
          for (const parent of parentsOf(node)) {
            if (parent === node || color.get(parent) !== 2) continue;
            depth = Math.max(depth, (depths.get(parent) ?? 0) + 1);
          }
          depths.set(node, depth);
          color.set(node, 2);
          stack.pop();
          continue;
        }
        frame.expanded = true;
        color.set(node, 1);
        for (const parent of parentsOf(node)) {
          if (parent === node || scheduled.has(parent)) continue;
          // 已在栈上的节点（color === 1）为环边，跳过；scheduled 去重避免重复展开
          scheduled.add(parent);
          stack.push({ node: parent, expanded: false });
        }
      }
    }

    const indexed = list.map((hook, index) => ({ hook, index, depth: depths.get(hook) ?? 0 }));
    indexed.sort((a, b) => {
      const pa = a.hook.options?.priority ?? 100;
      const pb = b.hook.options?.priority ?? 100;
      if (pa !== pb) return pa - pb;
      if (a.depth !== b.depth) {
        return direction === 'up' ? b.depth - a.depth : a.depth - b.depth;
      }
      const sa = a.hook.seq ?? 0;
      const sb = b.hook.seq ?? 0;
      return sa - sb;
    });

    return indexed.map((entry) => entry.hook);
  }

  // 职责：once 标记

  const marks = new WeakMap();

  /**
   * 判断某个 key 下的 hook 是否已执行。
   * @param {object} key 元素或 hook 记录
   * @param {number} hookId hook id
   * @returns {boolean} 是否已执行
   */
  function hasRun(key, hookId) {
    return marks.get(key)?.has(hookId) === true;
  }

  /**
   * 记录某个 key 下的 hook 已执行。
   * @param {object} key 元素或 hook 记录
   * @param {number} hookId hook id
   * @returns {void}
   */
  function markRun(key, hookId) {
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
  function shouldRunOnce(key, hookId) {
    if (hasRun(key, hookId)) return false;
    markRun(key, hookId);
    return true;
  }

  // 职责：hook 耗时打点

  let defaultOptions$1 = {};
  let defaultConfigured$1 = false;

  /**
   * 配置兜底打点选项；仅首次生效，避免后创建的实例覆盖前一个实例的默认配置。
   * 各实例通过自身的 options 隔离，互不干扰。
   * @param {object} options 生命周期 options
   * @returns {void}
   */
  function configureMetrics(options) {
    if (!defaultConfigured$1) {
      defaultOptions$1 = options || {};
      defaultConfigured$1 = true;
    }
  }

  /**
   * 上报一次 hook 执行耗时。
   * @param {{ type: string, hookId?: number, cost: number, start?: number, end?: number, status?: 'complete'|'error'|'timeout', lc?: object }} metric 打点
   * @returns {void}
   */
  function emitMetric(metric) {
    const options = metric.lc?.options ?? metric.options ?? defaultOptions$1;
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

  // 职责：错误收集与上报（按实例隔离，避免多实例互相污染）

  let defaultOptions = {};
  let defaultConfigured = false;
  /** 错误队列默认保留上限，避免长期运行或高频报错时无界增长导致内存泄漏。 */
  const DEFAULT_MAX_ERRORS = 100;
  /** 无实例时的默认错误队列（向后兼容导出）。 */
  const reportQueue = [];
  /** 按 lifecycle 实例隔离的错误队列，使用 WeakMap 避免持有实例引用。 */
  const instanceQueues = new WeakMap();

  function limitFor(options) {
    const value = options?.maxErrors;
    if (typeof value === 'number' && Number.isFinite(value) && value >= 1) {
      return Math.floor(value);
    }
    return DEFAULT_MAX_ERRORS;
  }

  function appendError(queue, payload, max) {
    queue.push(payload);
    if (queue.length > max) {
      // 丢弃最旧的错误，保留最近 max 条，避免 error/element 等引用长期滞留
      queue.splice(0, queue.length - max);
    }
  }

  /**
   * 配置兜底错误处理选项；仅首次生效，避免后创建的实例覆盖前一个实例的默认配置。
   * 各实例通过自身的 options 隔离，互不干扰。
   */
  function configureErrors(options) {
    if (!defaultConfigured) {
      defaultOptions = options || {};
      defaultConfigured = true;
    }
  }

  function queueFor(lc) {
    if (!lc || typeof lc !== 'object') return reportQueue;
    let q = instanceQueues.get(lc);
    if (!q) {
      q = [];
      instanceQueues.set(lc, q);
    }
    return q;
  }

  function clearReportQueue(lc) {
    if (lc && typeof lc === 'object') {
      const q = instanceQueues.get(lc);
      if (q) q.length = 0;
      return;
    }
    reportQueue.length = 0;
  }

  function handleError(err, ctx) {
    ctx = ctx || {};
    const options = ctx.lc?.options ?? ctx.options ?? defaultOptions;
    const payload = {
      type: ctx.type,
      hookId: ctx.hookId,
      element: ctx.element,
      meta: ctx.meta,
      fatal: !!ctx.fatal,
      error: err,
    };
    // 按实例隔离记录，并有界裁剪，避免多个 lifecycle 实例的错误混入同一队列或无限增长
    appendError(queueFor(ctx.lc), payload, limitFor(options));
    if (typeof options.onError === 'function') {
      options.onError(err, payload);
    }
    // 未配置 onError 时至少告警，避免错误被完全静默；debug 模式下输出完整信息
    else if (typeof console !== 'undefined' && typeof console.warn === 'function') {
      if (options.debug && typeof console.error === 'function') {
        console.error('[lifecycle-kit] hook error', payload);
      } else {
        console.warn('[lifecycle-kit] hook error (no onError configured):', payload.type || 'unknown', err);
      }
    }
    if (ctx.fatal) throw err;
  }

  // 职责：日志工具

  /**
   * 创建带自定义 logger 的日志器。
   * @param {object} [options] 生命周期 options
   * @returns {{ debug: Function, info: Function, warn: Function, error: Function, log: Function }} 日志器
   */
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

  // 职责：异步 hook 工具


  /**
   * 为 Promise 添加超时。
   * @param {Promise<*>|*} promise 目标
   * @param {number} [timeout=0] 超时毫秒
   * @param {Function} [onTimeout] 超时回调
   * @returns {Promise<*>} 结果
   */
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

  /**
   * 串行执行 hook。
   * @param {Array<object>} hooks hook 列表
   * @param {object} context 上下文
   * @param {Function} [executor] 自定义执行器
   * @returns {Promise<Array<*>>} 结果列表
   */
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

  // 职责：lc:* 事件桥接

  /**
   * 把 hook 调用桥接为 lc:* CustomEvent。
   * @param {object} lc 生命周期实例
   * @param {string} type hook 类型
   * @param {object} context 上下文
   * @returns {void}
   */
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
    const prefix = lc.options?.eventPrefix ?? 'lc:';
    const name = `${prefix}${type}`;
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

  // 职责：调度器与元素管理器共享的内部约定 Symbol
  // 使用 Symbol 键避免污染用户可见的 hook 上下文字段。

  /** 只触发绑定到指定元素的 hook。 */
  const ELEMENT_ONLY = Symbol.for('lifecycle-kit.elementOnly');

  /** 当前 deferred 批次中仍有未 settle 的异步 hook。 */
  const DEFERRED_PENDING = Symbol.for('lifecycle-kit.deferredPending');

  /** deferred 批次全部 settle 后的回调。 */
  const ON_DEFERRED_SETTLED = Symbol.for('lifecycle-kit.onDeferredSettled');

  // 职责：hook 调度


  /**
   * 判断值是否 thenable。
   * @param {*} value 值
   * @returns {boolean} 是否 Promise-like
   */
  function isPromise(value) {
    return (
      value !== null &&
      (typeof value === 'object' || typeof value === 'function') &&
      typeof value.then === 'function'
    );
  }

  /**
   * 创建调度器。
   * @param {object} registry hook 注册表
   * @param {object} [options] 选项
   * @returns {{ run: Function, runSync: Function, sortHooks: Function, runAsync: Function }} 调度器
   */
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
        if (context?.[ELEMENT_ONLY]) {
          return bound !== undefined && bound !== null && bound === context.el;
        }
        if (bound !== undefined && bound !== null) {
          return context?.el === bound;
        }
        return true;
      });
      return sortHooks(hooks, directionFor(type));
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

    function metric(hook, start, end, status = 'complete') {
      emitMetric({
        type: hook.type,
        hookId: hook.id,
        cost: end - start,
        start,
        end,
        status,
        lc,
        options: lc ? undefined : instanceOptions,
      });
    }

    function createHookContext(context) {
      const controller = new AbortController();
      const cleanups = [];
      let finished = false;

      function runCleanups() {
        const list = cleanups.splice(0).reverse();
        for (const fn of list) {
          try {
            fn();
          } catch (err) {
            handleError(err, { type: 'cleanup', lc });
          }
        }
      }

      function finish(reason) {
        if (finished) return;
        finished = true;
        try {
          controller.abort(reason);
        } catch {
          controller.abort();
        }
        runCleanups();
      }

      function onCleanup(fn) {
        if (typeof fn !== 'function') return () => {};
        if (finished) {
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

      const hookContext = { ...context, signal: controller.signal, onCleanup };
      return { controller, hookContext, finish };
    }

    function runSync(type, context = {}) {
      const hooks = collect(type, context);
      const results = [];
      if (!hooks.length) emitBridgeEvent(lc, type, context);
      for (const hook of hooks) {
        if (!allowOnce(hook, context)) continue;
        const start = now();
        const { hookContext, finish } = createHookContext(context);
        let result;
        let failed = false;
        try {
          result = hook.fn(hookContext);
        } catch (err) {
          failed = true;
          finish('error');
          report(hook, hookContext, err);
        }
        const end = now();
        metric(hook, start, end, failed ? 'error' : 'complete');
        if (isPromise(result)) {
          // 允许 sync hook 执行异步逻辑；同步部分立即执行，Promise settle 后再收敛 signal 与清理
          Promise.resolve(result).then(
            () => finish('complete'),
            (err) => {
              finish('error');
              report(hook, hookContext, err);
            },
          );
        } else if (!failed) {
          finish('complete');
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
        const { hookContext, finish } = createHookContext(context);
        let result;
        let failed = false;
        try {
          result = hook.fn(hookContext);
        } catch (err) {
          failed = true;
          finish('error');
          report(hook, hookContext, err);
        }
        if (isPromise(result)) {
          tail.push({ hook, start, promise: result, finish, timedOut: false });
        } else {
          if (!failed) finish('complete');
          const end = now();
          metric(hook, start, end, failed ? 'error' : 'complete');
          if (!failed) results.push(result);
          emitBridgeEvent(lc, type, context);
        }
      }

      if (tail.length) {
        try {
          context[DEFERRED_PENDING] = tail.length;
        } catch {
        }
        queueMicrotask(() => {
          Promise.allSettled(
            tail.map((entry) =>
              withTimeout(entry.promise, timeout, () => {
                entry.timedOut = true;
                entry.finish('timeout');
                logger.warn(`hook "${type}" 超时（${timeout}ms）`, {
                  type,
                  hookId: entry.hook.id,
                });
              }),
            ),
          ).then((settled) => {
            settled.forEach((outcome, index) => {
              const entry = tail[index];
              const end = now();
              const status = entry.timedOut
                ? 'timeout'
                : outcome.status === 'rejected'
                  ? 'error'
                  : 'complete';
              entry.finish(status);
              if (outcome.status === 'rejected') {
                report(entry.hook, context, outcome.reason);
              }
              metric(entry.hook, entry.start, end, status);
              emitBridgeEvent(lc, type, context);
            });
            if (typeof context[ON_DEFERRED_SETTLED] === 'function') {
              try {
                context[ON_DEFERRED_SETTLED]();
              } catch (err) {
                handleError(err, { type, lc });
              }
            }
          });
        });
      } else {
        try {
          context[DEFERRED_PENDING] = 0;
        } catch {
        }
        if (typeof context[ON_DEFERRED_SETTLED] === 'function') {
          try {
            context[ON_DEFERRED_SETTLED]();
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
      const runnableHooks = hooks.map((hook) => ({
        ...hook,
        options: { ...hook.options, lc },
      }));
      return runSeries(runnableHooks, context, async (hook, ctx) => {
        const start = now();
        const { hookContext, finish } = createHookContext(ctx);
        let timedOut = false;
        try {
          const value = await withTimeout(hook.fn(hookContext), timeout, () => {
            timedOut = true;
            finish('timeout');
            logger.warn(`hook "${type}" 超时（${timeout}ms）`, {
              type,
              hookId: hook.id,
            });
          });
          const end = now();
          metric(hook, start, end, timedOut ? 'timeout' : 'complete');
          emitBridgeEvent(lc, type, ctx);
          if (!timedOut) finish('complete');
          return value;
        } catch (err) {
          const end = now();
          finish('error');
          metric(hook, start, end, timedOut ? 'timeout' : 'error');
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

    function sortHooks$1(type) {
      return sortHooks(registry.get(type), directionFor(type));
    }

    return { run, runSync, runAsync, sortHooks: sortHooks$1, collect };
  }

  // 职责：以弱映射保存 lifecycle 实例的私有内部引用，避免在公共对象上暴露下划线属性。
  const store = new WeakMap();

  /** 关联实例与内部依赖（registry / scheduler / logger）。 */
  function setInternals(lc, internals) {
    if (lc && typeof lc === 'object') store.set(lc, internals);
  }

  /** 获取实例内部依赖；非 lifecycle 实例返回 undefined。 */
  function getInternals(lc) {
    return lc && typeof lc === 'object' ? store.get(lc) : undefined;
  }

  // 职责：托管定时器


  /**
   * 托管 setTimeout。
   * @param {object} scope Scope
   * @param {Function} fn 回调
   * @param {number} [ms=0] 延迟
   * @returns {*} 定时器 id
   */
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

  /**
   * 托管 setInterval。
   * @param {object} scope Scope
   * @param {Function} fn 回调
   * @param {number} [ms=0] 间隔
   * @returns {*} 定时器 id
   */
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

  // 职责：托管事件监听

  /**
   * 托管事件监听。
   * @param {object} scope Scope
   * @param {EventTarget} target 事件目标
   * @param {string} type 事件类型
   * @param {Function} fn 回调
   * @param {boolean|AddEventListenerOptions} [options] 监听选项
   * @returns {void}
   */
  function addManagedListener(scope, target, type, fn, options) {
    if (!target || typeof target.addEventListener !== 'function') return;
    const signal = scope.signal;
    if (typeof options === 'boolean') {
      target.addEventListener(type, fn, { capture: options, signal });
      return;
    }
    target.addEventListener(type, fn, { ...(options || {}), signal });
  }

  // 职责：托管 fetch

  /**
   * 托管 fetch。
   * @param {object} scope Scope
   * @param {string|URL} url 地址
   * @param {RequestInit} [options] fetch 选项
   * @returns {Promise<Response>} 响应
   */
  function managedFetch(scope, url, options = {}) {
    if (typeof globalThis.fetch !== 'function') {
      return Promise.reject(new Error('fetch is not available in this environment'));
    }
    return globalThis.fetch(url, { ...options, signal: scope.signal });
  }

  // 职责：副作用作用域


  function abortError(reason) {
    const message = 'The operation was aborted.';
    if (typeof DOMException === 'function') return new DOMException(message, 'AbortError');
    const err = new Error(message);
    err.name = 'AbortError';
    if (reason !== undefined) err.reason = reason;
    return err;
  }

  /**
   * 创建一个副作用作用域。
   * @param {object} lc 生命周期实例
   * @param {object|null} [parent=null] 父 scope
   * @returns {object} Scope
   */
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
        // 回退实现与原生 scheduler.postTask 语义对齐：
        // 1) 尊重 signal，取消未执行任务并以 AbortError 拒绝；
        // 2) 统一使用宏任务（background 可用时走 idle 回调），
        //    避免 user-blocking 用微任务导致与原生 task 级调度顺序不一致。
        return new Promise((resolve, reject) => {
          const signal = controller.signal;
          if (signal.aborted) {
            reject(abortError(signal.reason));
            return;
          }
          let settled = false;
          let cancel = () => {};
          const cleanup = () => signal.removeEventListener('abort', onAbort);
          const onAbort = () => {
            if (settled) return;
            settled = true;
            cancel();
            cleanup();
            reject(abortError(signal.reason));
          };
          const run = () => {
            if (settled) return;
            settled = true;
            cleanup();
            try {
              resolve(fn());
            } catch (err) {
              reject(err);
            }
          };
          const ric =
            priority === 'background'
              ? typeof globalThis.requestIdleCallback === 'function'
                ? globalThis.requestIdleCallback.bind(globalThis)
                : typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function'
                  ? window.requestIdleCallback.bind(window)
                  : null
              : null;
          if (ric) {
            const id = ric(run, { timeout: 100 });
            cancel = () => {
              const cic =
                typeof globalThis.cancelIdleCallback === 'function'
                  ? globalThis.cancelIdleCallback.bind(globalThis)
                  : typeof window !== 'undefined' && typeof window.cancelIdleCallback === 'function'
                    ? window.cancelIdleCallback.bind(window)
                    : null;
              if (cic) cic(id);
            };
          } else {
            const id = globalThis.setTimeout(run, 0);
            cancel = () => globalThis.clearTimeout(id);
          }
          signal.addEventListener('abort', onAbort, { once: true });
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

      /**
       * 释放作用域资源。即使某个子作用域或清理项抛错也会继续清理其余资源，
       * 但会把所有清理错误汇总返回（空数组表示全部成功），避免异常被静默掩盖；
       * 子作用域的错误已由其自身上报，父作用域仅收集不重复上报。
       * @returns {unknown[]} 清理过程中发生的错误列表
       */
      dispose() {
        if (disposed) return [];
        disposed = true;
        const errors = [];
        for (const child of children) {
          try {
            const childErrors = child.dispose();
            if (Array.isArray(childErrors)) errors.push(...childErrors);
          } catch (err) {
            errors.push(err);
            handleError(err, { type: 'cleanup', lc });
          }
        }
        children.length = 0;
        try {
          controller.abort();
        } catch (err) {
          errors.push(err);
          handleError(err, { type: 'cleanup', lc });
        }
        const list = cleanups.slice().reverse();
        cleanups.length = 0;
        for (const fn of list) {
          try {
            fn();
          } catch (err) {
            errors.push(err);
            handleError(err, { type: 'cleanup', lc });
          }
        }
        return errors;
      },
    };

    return scope;
  }

  // 职责：元素生命周期状态机

  /** 元素状态常量。 */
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

  /**
   * 获取元素状态。
   * @param {Element} el 元素
   * @returns {{ status: string, cancelled: boolean, asyncPromise?: Promise<*> }} 状态
   */
  function getState(el) {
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

  /**
   * 重置元素状态为 idle。
   * @param {Element} el 元素
   * @returns {void}
   */
  function resetState(el) {
    states.set(el, { status: ElemStatus.IDLE, cancelled: false });
  }

  // 职责：元素生命周期管理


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
  function createElementManager(lc) {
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

  // 职责：跨框架生命周期契约

  /**
   * 创建跨框架契约方法。
   * @param {object} lc 生命周期实例
   * @param {object} manager 元素管理器
   * @returns {{ mount: Function, update: Function, unmount: Function }} 契约
   */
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

  // 职责：SSR 支持

  /**
   * 检测 SSR 环境。
   * @returns {boolean} 是否 SSR
   */
  function isSSR() {
    return typeof window === 'undefined' || typeof document === 'undefined';
  }

  /**
   * 检测是否处于 Worker 环境。
   * @returns {boolean} 是否 Worker
   */
  function isWorker() {
    const global = globalThis;
    try {
      if (
        typeof global.WorkerGlobalScope !== 'undefined' &&
        typeof global.self !== 'undefined' &&
        global.self instanceof global.WorkerGlobalScope
      ) {
        return true;
      }
    } catch {
    }
    return typeof global.importScripts === 'function' && typeof global.document === 'undefined';
  }

  /**
   * 提示 SSR 下的 DOM hook。
   * @param {string} type hook 类型
   * @param {object} [logger] 日志器
   * @returns {void}
   */
  function warnSSR(type, logger) {
    if (logger && typeof logger.warn === 'function') {
      logger.warn(`[SSR] hook "${type}" 已注册为 no-op`);
    }
  }

  // 职责：文档就绪调度

  /**
   * 绑定文档就绪事件。
   * @param {object} lc 生命周期实例
   * @param {Function} onReady 就绪回调
   * @returns {void}
   */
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

  // 职责：页面可见性事件桥接

  /**
   * 绑定页面可见性事件。
   * @param {object} lc 生命周期实例
   * @returns {void}
   */
  function bindVisibility(lc) {
    if (typeof document === 'undefined') return;
    lc.scope().addEventListener(document, 'visibilitychange', (event) => {
      const hidden = document.visibilityState === 'hidden';
      lc.run('visibilityChange', { hidden, raw: event });
      lc.run(hidden ? 'pageHide' : 'pageRestore', {
        hidden,
        source: 'visibilitychange',
        raw: event,
      });
    });
  }

  // 职责：页面卸载事件桥接

  const BEFORE_UNLOAD_MESSAGE = 'unsaved changes';

  /**
   * 绑定卸载相关事件。
   *
   * 注意：pagehide 不销毁根 scope。原生能力桥接（visibility / focus / dialog /
   * command / streaming / content-vis / picture / resources）都注册在根 scope 上，
   * 若在 pagehide 时 dispose 根 scope，bfcache 恢复后这些监听将永久失效。
   * 页面真正卸载时浏览器会自行回收，无需手动清理。
   *
   * @param {object} lc 生命周期实例
   * @returns {void}
   */
  function bindUnload(lc) {
    if (typeof window === 'undefined') return;
    let leaving = false;
    const scope = lc.scope();

    scope.addEventListener(
      window,
      'beforeunload',
      (e) => {
        const results = lc.runSync('beforeLeave', { event: e, raw: e });
        if (
          results.some((result) => typeof result === 'string' && result) ||
          e.defaultPrevented
        ) {
          e.preventDefault();
          e.returnValue = BEFORE_UNLOAD_MESSAGE;
          return BEFORE_UNLOAD_MESSAGE;
        }
        return undefined;
      },
    );

    scope.addEventListener(
      window,
      'pagehide',
      (e) => {
        if (leaving) return;
        leaving = true;
        lc.runSync('pageUnload', { persisted: e.persisted, raw: e });
      },
    );

    scope.addEventListener(
      window,
      'pageshow',
      (e) => {
        if (!e.persisted) return;
        leaving = false;
        lc.run('pageRestore', { persisted: true, source: 'pageshow', raw: e });
      },
    );
  }

  // 职责：资源加载事件桥接

  const RESOURCE_TAGS = new Set([
    'IMG',
    'SCRIPT',
    'LINK',
    'IFRAME',
    'VIDEO',
    'AUDIO',
    'SOURCE',
  ]);

  const RESOURCE_EVENT_HANDLED$1 = Symbol.for('lifecycle-kit.resourceLoadHandled');

  /**
   * 绑定资源加载事件。
   * @param {EventTarget|Document|Element} root 根节点
   * @param {object} lc 生命周期实例
   * @returns {void}
   */
  function bindResources(root, lc) {
    if (!root) return;
    const scope = lc.scope();

    scope.addEventListener(
      root,
      'load',
      (e) => {
        const el = e.target;
        if (!el || !RESOURCE_TAGS.has(el.tagName)) return;
        if (e[RESOURCE_EVENT_HANDLED$1]) return;
        e[RESOURCE_EVENT_HANDLED$1] = true;
        lc.run('resourceLoaded', {
          el,
          type: el.tagName.toLowerCase(),
          url: el.currentSrc || el.src || el.href || '',
          raw: e,
        });
      },
      true,
    );

    if (typeof window !== 'undefined') {
      scope.addEventListener(window, 'load', (e) => {
        lc.run('resourcesLoaded', { event: e, raw: e });
      });
    }

    if (typeof document !== 'undefined' && document.readyState === 'complete') {
      queueMicrotask(() =>
        lc.run('resourcesLoaded', { readyState: document.readyState, raw: document }),
      );
    }
  }

  // 职责：自定义元素升级

  /**
   * 等待自定义元素定义。
   * @param {string} tagName 标签名
   * @param {object} lc 生命周期实例
   * @returns {Promise<void>} 定义完成
   */
  function waitForUpgrade(tagName, lc) {
    const ce =
      globalThis.customElements ??
      (typeof window !== 'undefined' ? window.customElements : undefined);
    if (!ce || typeof ce.whenDefined !== 'function') {
      return Promise.resolve();
    }
    const promise = ce.whenDefined(tagName);
    promise.then(() => lc.run('upgraded', { tagName, raw: promise }));
    return promise;
  }

  /**
   * 注册未定义自定义元素的升级等待。
   * @param {Element|Document} root 根节点
   * @param {object} lc 生命周期实例
   * @returns {void}
   */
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

  // 职责：无障碍辅助

  const inertOwners = new WeakMap();

  /**
   * 设置背景 inert。
   * @param {Element} topEl top-layer 元素
   * @param {object} lc 生命周期实例
   * @returns {void}
   */
  function applyInertBackground(topEl, lc) {
    if (typeof document === 'undefined' || !document.body) return;
    [...document.body.children].forEach((el) => {
      if (el === topEl || el.hasAttribute('inert')) return;
      el.setAttribute('inert', '');
      inertOwners.set(el, topEl);
      lc.run('inertApplied', { el, by: topEl, raw: topEl });
    });
  }

  /**
   * 移除背景 inert。
   * @param {Element} topEl top-layer 元素
   * @param {object} lc 生命周期实例
   * @returns {void}
   */
  function removeInertBackground(topEl, lc) {
    if (typeof document === 'undefined') return;
    document.querySelectorAll('[inert]').forEach((el) => {
      if (inertOwners.get(el) !== topEl) return;
      el.removeAttribute('inert');
      inertOwners.delete(el);
      lc.run('inertRemoved', { el, by: topEl, raw: topEl });
    });
  }

  /**
   * 绑定焦点事件。
   * @param {object} lc 生命周期实例
   * @returns {void}
   */
  function bindFocus(lc) {
    if (typeof document === 'undefined') return;
    const scope = lc.scope();

    scope.addEventListener(
      document,
      'focusin',
      (e) => {
        lc.run('focusIn', { el: e.target, raw: e });
      },
      true,
    );

    scope.addEventListener(
      document,
      'focusout',
      (e) => {
        lc.run('focusOut', { el: e.target, related: e.relatedTarget, raw: e });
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
            queueMicrotask(() => lc.run('autoFocused', { el: auto, raw: auto }));
          }
        });
      }
    });
    const target = document.body || document.documentElement;
    if (target) mo.observe(target, { childList: true, subtree: true });
    scope.onCleanup(() => mo.disconnect());
  }

  // 职责：Popover 事件桥接


  /**
   * 绑定 Popover 事件。
   * @param {EventTarget|Document|Element} root 根节点
   * @param {object} lc 生命周期实例
   * @returns {void}
   */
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
          raw: e,
        });
        if (open) applyInertBackground(el, lc);
        else removeInertBackground(el, lc);
      },
      true,
    );
  }

  // 职责：dialog 事件桥接


  function isModal(el) {
    try {
      return typeof el.matches === 'function' && el.matches(':modal');
    } catch {
      return false;
    }
  }

  /**
   * 绑定 dialog 事件。
   * @param {EventTarget|Document|Element} root 根节点
   * @param {object} lc 生命周期实例
   * @returns {void}
   */
  function bindDialog(root, lc) {
    if (!root) return;
    const scope = lc.scope();
    const opened = new WeakSet();

    function notifyOpen(el, event, raw = event) {
      if (opened.has(el)) return;
      opened.add(el);
      lc.run('dialogOpen', { el, event, raw });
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
        lc.run('dialogClose', { el, returnValue: el.returnValue, event: e, raw: e });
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
        const results = lc.runSync('dialogCancel', { el, event: e, raw: e });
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
        // e.target === dialog 也可能是点击了 dialog 自身的 padding。
        // 只有坐标落在 dialog 边框之外才视为 backdrop 点击。
        const rect =
          typeof el.getBoundingClientRect === 'function'
            ? el.getBoundingClientRect()
            : null;
        const { clientX: x, clientY: y } = e;
        const isBackdrop =
          !!rect &&
          Number.isFinite(x) &&
          Number.isFinite(y) &&
          (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom);
        if (!isBackdrop) return;
        lc.run('dialogBackdropClick', { el, event: e, raw: e, isBackdrop: true });
      },
      true,
    );

    if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
      const mo = new MutationObserver((mutations) => {
        for (const mutation of mutations) {
          const el = mutation.target;
          if (!el || el.tagName !== 'DIALOG') continue;
          if (el.hasAttribute('open')) notifyOpen(el, null, mutation);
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

  // 职责：command 事件桥接

  /**
   * 绑定 command 按钮点击。
   * @param {EventTarget|Document|Element} root 根节点
   * @param {object} lc 生命周期实例
   * @returns {void}
   */
  function bindCommand(root, lc) {
    if (!root) return;
    lc.scope().addEventListener(
      root,
      'click',
      (e) => {
        // command 属性按 HTML 规范只属于 button；避免误捕获任意 [command] 元素。
        const btn = e.target?.closest?.('button[command]');
        if (!btn) return;
        const commandFor =
          btn.getAttribute('commandfor') ?? btn.getAttribute('commandFor');
        const doc = btn.ownerDocument ?? (typeof document !== 'undefined' ? document : null);
        lc.run('command', {
          el: btn,
          command: btn.getAttribute('command'),
          target: commandFor && doc ? doc.getElementById(commandFor) : null,
          event: e,
          raw: e,
        });
      },
      true,
    );
  }

  // 职责：局部更新监听

  /**
   * 监听局部更新节点。
   * @param {Node} root 根节点
   * @param {object} lc 生命周期实例
   * @returns {void}
   */
  function bindStreaming(root, lc) {
    if (!root || typeof MutationObserver === 'undefined') return;
    const mo = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        mutation.addedNodes.forEach((node) => {
          if (node.nodeType !== 1) return;
          if (node.hasAttribute?.('data-patch')) {
            lc.run('patchApplied', { el: node, raw: mutation });
          }
          node.querySelectorAll?.('[data-patch]').forEach((el) => {
            lc.run('patchApplied', { el, raw: mutation });
          });
        });
      }
    });
    mo.observe(root, { childList: true, subtree: true });
    lc.scope().onCleanup(() => mo.disconnect());
  }

  // 职责：内容可见性事件

  /**
   * 监听内容可见性变化。
   *
   * 优先使用原生 contentvisibilityautostatechange：它由浏览器在元素进入/离开
   * content-visibility:auto 的跳过状态时触发，无论样式来自 CSS 文件、内联
   * style 还是类名。旧浏览器回退到 IntersectionObserver + 选择器。
   *
   * @param {Element|Document} root 根节点
   * @param {object} lc 生命周期实例
   * @returns {void}
   */
  function bindContentVis(root, lc) {
    if (!root || typeof root.addEventListener !== 'function') return;
    const scope = lc.scope();

    const supportsAutoState =
      typeof Element !== 'undefined' &&
      'oncontentvisibilityautostatechange' in Element.prototype;

    if (supportsAutoState) {
      scope.addEventListener(
        root,
        'contentvisibilityautostatechange',
        (e) => {
          const el = e.target;
          if (!el) return;
          lc.run(e.started ? 'contentRender' : 'contentUnrender', {
            el,
            raw: e,
            started: !!e.started,
          });
        },
        true,
      );
      return;
    }

    if (typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        const el = entry.target;
        if (entry.isIntersecting) lc.run('contentRender', { el, entry, raw: entry });
        else lc.run('contentUnrender', { el, entry, raw: entry });
      });
    });
    // 回退路径依赖内联 style 或 .content-vis 类名，CSS 文件中的规则无法被选择器命中。
    const selector = '[style*="content-visibility"], .content-vis';
    if (root.nodeType === 1 && root.matches?.(selector)) io.observe(root);
    if (typeof root.querySelectorAll === 'function') {
      root.querySelectorAll(selector).forEach((el) => io.observe(el));
    }
    scope.onCleanup(() => io.disconnect());
  }

  // 职责：懒加载资源事件

  const RESOURCE_EVENT_HANDLED = Symbol.for('lifecycle-kit.resourceLoadHandled');

  /**
   * 绑定懒加载资源事件。
   * @param {Element|Document} root 根节点
   * @param {object} lc 生命周期实例
   * @returns {void}
   */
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
        if (e[RESOURCE_EVENT_HANDLED]) return;
        e[RESOURCE_EVENT_HANDLED] = true;
        lc.run('resourceLoaded', {
          el,
          type: el.tagName.toLowerCase(),
          url: el.currentSrc || el.src || '',
          raw: e,
        });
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
          if (e?.[RESOURCE_EVENT_HANDLED]) return;
          if (e) e[RESOURCE_EVENT_HANDLED] = true;
          lc.run('resourceLoaded', { el, type: el.tagName.toLowerCase(), raw: e });
        },
        { once: true },
      );
    });
  }

  // 职责：响应式图片媒体查询

  /**
   * 绑定 picture 媒体查询。
   *
   * 除 boot 时的静态扫描外，还会通过 MutationObserver 监听动态插入的
   * <picture><source>，避免动态内容的 mediaChanged 监听缺失。
   *
   * @param {Element|Document} root 根节点
   * @param {object} lc 生命周期实例
   * @returns {void}
   */
  function bindPicture(root, lc) {
    if (!root || typeof root.querySelectorAll !== 'function') return;
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;

    const scope = lc.scopeOf(root) ?? lc.scope();
    const bound = new WeakSet();

    function bindSource(source) {
      if (!source || bound.has(source)) return;
      const media = source.getAttribute('media');
      if (!media) return;
      bound.add(source);
      const mql = window.matchMedia(media);
      const handler = (e) =>
        lc.run('mediaChanged', { media, matches: e.matches, source, raw: e });
      const elScope = lc.scopeOf(source) ?? scope;
      if (typeof mql.addEventListener === 'function') {
        elScope.addEventListener(mql, 'change', handler);
      } else if (typeof mql.addListener === 'function') {
        mql.addListener(handler);
        elScope.onCleanup(() => mql.removeListener(handler));
      }
    }

    const selector = 'picture source';
    if (root.nodeType === 1 && root.matches?.(selector)) bindSource(root);
    root.querySelectorAll(selector).forEach(bindSource);

    if (typeof MutationObserver !== 'undefined') {
      const mo = new MutationObserver((mutations) => {
        for (const mutation of mutations) {
          mutation.addedNodes.forEach((node) => {
            if (node.nodeType !== 1) return;
            if (node.matches?.(selector)) bindSource(node);
            node.querySelectorAll?.(selector).forEach(bindSource);
          });
        }
      });
      try {
        mo.observe(root, { childList: true, subtree: true });
        scope.onCleanup(() => mo.disconnect());
      } catch {
      }
    }
  }

  // 职责：View Transitions 桥接

  /**
   * 绑定 lc.viewTransition 方法。
   * beforeTransition 为 async kind，必须 await 后再调用 updateFn，
   * 避免异步 hook 与更新函数竞态。
   *
   * @param {object} lc 生命周期实例
   * @returns {Function} lc.viewTransition
   */
  function bindViewTransition(lc) {
    lc.viewTransition = async function viewTransition(updateFn) {
      const doc = typeof document !== 'undefined' ? document : null;
      if (!doc || typeof doc.startViewTransition !== 'function') {
        await lc.run('beforeTransition', { updateFn, raw: updateFn });
        const result = await updateFn();
        lc.run('transitionUpdate', { updateFn, result, raw: result });
        lc.run('afterTransition', { updateFn, raw: updateFn });
        return result;
      }

      const transition = doc.startViewTransition(async () => {
        await lc.run('beforeTransition', { updateFn, raw: updateFn });
        const result = await updateFn();
        lc.run('transitionUpdate', { updateFn, result, raw: result });
        return result;
      });
      await transition.finished;
      lc.run('afterTransition', { updateFn, raw: transition });
      return transition;
    };
    return lc.viewTransition;
  }

  // 职责：声明式属性解析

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

  /**
   * 解析全局引用。
   * @param {string} name 引用名
   * @param {object} [root] 根对象
   * @returns {*} 解析结果
   */
  function resolveRef(name, root) {
    if (typeof name !== 'string') return undefined;
    let path = name.trim();
    if (!path) return undefined;
    if (path.startsWith('window.')) path = path.slice('window.'.length);
    let current =
      (typeof window !== 'undefined' ? window : globalThis);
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

  /**
   * 解析单个元素的 data-lc-* 属性。
   * @param {Element} el 元素
   * @returns {{ hooks: Record<string, Function>, options: object }|null} 解析结果
   */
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

  /**
   * 扫描 root 内的声明式元素并绑定生命周期。
   * @param {Element|Document|DocumentFragment} root 根节点
   * @param {object} lc 生命周期实例
   * @returns {void}
   */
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

  /**
   * 重置声明式绑定缓存。
   * @param {object} lc 生命周期实例
   * @returns {void}
   */
  function resetDeclarative(lc) {
    boundByLc.set(lc, new WeakSet());
  }

  // 职责：自动 boot


  /**
   * 创建自动 boot 控制器。
   * @param {object} lc 生命周期实例
   * @returns {{ boot: Function, reset: Function, isReadyFired: Function }} 控制器
   */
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
      // bindResources 先注册捕获阶段 load 监听，保证 resourceLoaded 载荷带 url
      bindResources(document, lc);
      bindLazy(document, lc);
      bindPicture(document, lc);
      bindVisibility(lc);
      bindViewTransition(lc);
    }

    function handleReady() {
      if (readyFired) return;
      readyFired = true;
      lc.runSync('ready', { raw: document });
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

  // 职责：属性代理

  const proxyMap = new WeakMap();

  /**
   * 为元素创建属性代理。
   * @param {Element} el 元素
   * @param {object} lc 生命周期实例
   * @returns {Proxy} 属性代理
   */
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
        // 同步写回 DOM，使 props.checked = true 真正反映到元素上。
        if (typeof key === 'string' && el && key in el) {
          try {
            el[key] = value;
          } catch {
            // 只读属性忽略，仅保留代理内部状态与通知
          }
        }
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

  // 职责：Trusted Types 封装（实际净化与校验，而非直接放行原始字符串）

  const policies = new Map();

  /** 可能携带可执行内容的标签，需整体移除。 */
  const DANGEROUS_TAGS = [
    'script', 'style', 'iframe', 'object', 'embed', 'link',
    'meta', 'base', 'form', 'svg', 'math', 'template',
  ];

  /** 可能触发脚本执行的 URL 属性值协议。 */
  const DANGEROUS_SCHEME = /^\s*(?:javascript|vbscript|data\s*:\s*(?:text\/html|image\/svg\+xml))/i;

  /** 需要校验协议的属性名。 */
  function isURIAttribute(name) {
    const lower = String(name).toLowerCase();
    return (
      lower === 'href' || lower === 'src' || lower === 'action' ||
      lower === 'formaction' || lower === 'poster' || lower === 'background' ||
      lower === 'xlink:href' || lower.endsWith(':href') || lower.endsWith(':src')
    );
  }

  /** 事件处理器或可执行文档属性。 */
  function isExecutableAttribute(name) {
    const lower = String(name).toLowerCase();
    return /^on[a-z]/.test(lower) || lower === 'srcdoc';
  }

  /** 对 HTML 字符串做基础净化，移除脚本标签、事件处理器与危险协议。 */
  function sanitizeHTML(raw) {
    let s = String(raw);
    for (const tag of DANGEROUS_TAGS) {
      s = s.replace(
        new RegExp(`<\\s*${tag}\\b[^>]*>[\\s\\S]*?<\\s*\\/\\s*${tag}\\s*>`, 'gi'),
        '',
      );
      s = s.replace(new RegExp(`<\\s*${tag}\\b[^>]*\\/?>`, 'gi'), '');
    }
    // 移除 on* 事件处理器属性
    s = s.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
    // 清除 URL 属性中的危险协议
    s = s.replace(
      /(\s(?:[a-z-]+:)?(?:href|src|action|formaction|poster|background)\s*=\s*["']?)\s*(?:javascript|vbscript|data\s*:\s*(?:text\/html|image\/svg\+xml))[^"'\s>>]*/gi,
      '$1',
    );
    return s;
  }

  /** 校验脚本/资源 URL 协议，拒绝可执行伪协议。 */
  function sanitizeScriptURL(raw) {
    const s = String(raw);
    if (DANGEROUS_SCHEME.test(s)) {
      throw new Error('Trusted Types: 拒绝不安全的脚本 URL');
    }
    return s;
  }

  /** 校验待设置的属性名与值，拒绝可执行属性与危险协议。 */
  function validateAttribute(name, value) {
    const key = String(name);
    if (isExecutableAttribute(key)) {
      throw new Error(`Trusted Types: 拒绝设置可执行属性 "${key}"`);
    }
    if (isURIAttribute(key) && DANGEROUS_SCHEME.test(String(value))) {
      throw new Error(`Trusted Types: 拒绝设置危险协议的 URL 属性 "${key}"`);
    }
    if (key.toLowerCase() === 'style' && /expression\s*\(|javascript\s*:/i.test(String(value))) {
      throw new Error('Trusted Types: 拒绝设置包含可执行表达式的 style');
    }
  }

  function normalizeOptions(options = {}) {
    if (typeof options === 'string') {
      return { mode: 'auto', name: options, clearOnDispose: true };
    }
    return {
      mode: options.trustedTypes ?? 'auto',
      name: options.trustedTypesPolicyName ?? options.trustedTypesPolicy ?? 'lifecycle-kit',
      logger: options.logger,
      clearOnDispose: options.clearOnDispose !== false,
    };
  }

  function resolveOptions(scope, options) {
    if (options) return normalizeOptions(options);
    if (scope?._lc?.options) return normalizeOptions(scope._lc.options);
    return normalizeOptions({});
  }

  function getPolicy(options) {
    const { mode, name, logger } = normalizeOptions(options);
    if (mode === false || mode === 'off' || mode === 'false') return null;
    if (typeof window === 'undefined' || !window.trustedTypes) {
      if (mode === 'strict') throw new Error('Trusted Types 不可用（strict 模式）');
      return null;
    }
    if (typeof window.trustedTypes.createPolicy !== 'function') {
      if (mode === 'strict') throw new Error('Trusted Types createPolicy 不可用（strict 模式）');
      return null;
    }
    const cached = policies.get(name);
    if (cached !== undefined) return cached;
    try {
      const policy = window.trustedTypes.createPolicy(name, {
        createHTML: (s) => sanitizeHTML(s),
        createScriptURL: (s) => sanitizeScriptURL(s),
      });
      policies.set(name, policy);
      return policy;
    } catch (err) {
      policies.set(name, null);
      if (mode === 'strict') {
        throw new Error(`Trusted Types policy "${name}" 创建失败（strict 模式）`, {
          cause: err,
        });
      }
      if (mode === true && typeof logger === 'function') {
        try {
          logger({ level: 'warn', message: `Trusted Types policy "${name}" 创建失败` });
        } catch {
        }
      }
      return null;
    }
  }

  /**
   * 安全写入 HTML：先净化，再经 Trusted Types policy 转换。
   * @param {object} scope Scope
   * @param {Element} el 元素
   * @param {string} html HTML 字符串
   * @param {object} [options] 生命周期选项，clearOnDispose:false 可保留内容
   * @returns {void}
   */
  function safeHTML(scope, el, html, options) {
    if (!el) return;
    const resolved = resolveOptions(scope, options);
    const policy = getPolicy(resolved);
    const clean = sanitizeHTML(html);
    const content = policy ? policy.createHTML(clean) : clean;
    el.innerHTML = content;
    if (resolved.clearOnDispose && scope && typeof scope.onCleanup === 'function') {
      scope.onCleanup(() => {
        const current = getPolicy(resolved);
        el.innerHTML = current ? current.createHTML('') : '';
      });
    }
  }

  /**
   * 安全设置属性：校验属性名与值后写入。
   * @param {object} scope Scope
   * @param {Element} el 元素
   * @param {string} name 属性名
   * @param {string} value 属性值
   * @param {object} [options] 生命周期选项，clearOnDispose:false 可保留属性
   * @returns {void}
   */
  function safeSetAttribute(scope, el, name, value, options) {
    if (!el) return;
    validateAttribute(name, value);
    el.setAttribute(name, value);
    const resolved = resolveOptions(scope, options);
    if (resolved.clearOnDispose && scope && typeof scope.onCleanup === 'function') {
      scope.onCleanup(() => el.removeAttribute(name));
    }
  }

  // 职责：生命周期工厂


  /** 库版本。 */
  const VERSION = '0.1.0';

  /**
   * 创建生命周期实例。
   * @param {object} [userOptions] Options
   * @returns {object} Lifecycle
   */
  function createLifecycle(userOptions = {}) {
    const deferBoot = !!userOptions._deferBoot;
    const detectedSSR = isSSR();
    const worker = isWorker();
    const options = {
      debug: false,
      ssr: detectedSSR,
      autoBoot: true,
      hookTimeout: 3000,
      domEvents: true,
      eventPrefix: 'lc:',
      trustedTypes: 'auto',
      trustedTypesPolicyName: 'lifecycle-kit',
      ...userOptions,
    };
    options.ssr = userOptions.ssr === undefined ? detectedSSR : !!userOptions.ssr;
    options.autoBoot = userOptions.autoBoot === undefined ? true : !!userOptions.autoBoot;
    options.domEvents = userOptions.domEvents === undefined ? true : !!userOptions.domEvents;
    options.eventPrefix = userOptions.eventPrefix === undefined ? 'lc:' : userOptions.eventPrefix;
    options.trustedTypes = userOptions.trustedTypes === undefined ? 'auto' : userOptions.trustedTypes;
    options.trustedTypesPolicyName =
      userOptions.trustedTypesPolicyName ??
      userOptions.trustedTypesPolicy ??
      'lifecycle-kit';
    delete options._deferBoot;

    const logger = createLogger(options);
    const domDisabled = options.ssr;
    if (worker) {
      logger.warn(
        options.ssr
          ? 'Worker 环境：未检测到 DOM，DOM 相关 hook 已禁用；可通过 ssr: false 显式覆盖'
          : 'Worker 环境：缺少 document，DOM 相关 hook 可能不可用',
        { worker: true, ssr: options.ssr },
      );
    }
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
      const controller = new AbortController();
      const cleanups = [];
      let finished = false;

      function finish(reason) {
        if (finished) return;
        finished = true;
        try {
          controller.abort(reason);
        } catch {
          controller.abort();
        }
        const list = cleanups.splice(0).reverse();
        for (const cleanup of list) {
          try {
            cleanup();
          } catch (err) {
            handleError(err, { type: 'cleanup', lc });
          }
        }
      }

      function onCleanup(fn) {
        if (typeof fn !== 'function') return () => {};
        if (finished) {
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

      function report(err) {
        handleError(err, {
          type: 'ready',
          meta: ctx,
          fatal: !!hookOptions.fatal,
          lc,
        });
      }

      let result;
      try {
        result = fn({ ...ctx, signal: controller.signal, onCleanup });
      } catch (err) {
        finish('error');
        report(err);
        return;
      }

      // 允许 ready 阶段执行异步初始化；同步部分立即执行，Promise settle 后再收敛 signal 与清理。
      if (isPromise(result)) {
        Promise.resolve(result).then(
          () => finish('complete'),
          (err) => {
            finish('error');
            report(err);
          },
        );
        return;
      }
      finish('complete');
    }

    function on(type, fn, hookOptions = {}) {
      if (typeof type !== 'string' || typeof fn !== 'function') return () => {};

      if (domDisabled) {
        if (type === 'ready' && options.ssr) {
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

    // 记录本实例创建的命名空间，便于 reset 清理，避免残留污染宿主全局对象
    const ownedNamespaces = new Map();

    function namespace(name, hooks) {
      const target = typeof window !== 'undefined' ? window : globalThis;
      if (!target || typeof name !== 'string' || !name) return hooks;
      // 仅允许合法的标识符键，避免污染原型等特殊属性
      if (!/^[A-Za-z_$][\w$]*$/.test(name)) {
        logger.warn(`namespace 名称非法，已跳过: ${name}`, { type: 'namespace' });
        return hooks;
      }
      const hadOwn = Object.prototype.hasOwnProperty.call(target, name);
      const owner = ownedNamespaces.get(name);
      if (hadOwn && owner !== target) {
        logger.warn(`namespace "${name}" 已存在于全局对象，已跳过以避免覆盖`, { type: 'namespace' });
        return hooks;
      }
      target[name] = hooks;
      ownedNamespaces.set(name, target);
      return hooks;
    }

    function clearNamespaces() {
      for (const [name, target] of ownedNamespaces) {
        try {
          delete target[name];
        } catch {
          // 忽略不可删除的宿主属性
        }
      }
      ownedNamespaces.clear();
    }

    function defineHook(type, definition = {}) {
      defineHookKind(type, definition.kind ?? 'sync', definition.timeout);
    }

    function element(el, hooks, elementOptions = {}) {
      if (!el) return root().createChild();
      if (domDisabled) {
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

    let scheduler = null;

    function run(type, context = {}) {
      return scheduler.run(type, context);
    }

    function runSync(type, context = {}) {
      return scheduler.runSync(type, context);
    }

    function simulate(type, context = {}) {
      return scheduler.run(type, { ...context, simulated: true });
    }

    function safeHTML$1(targetScope, el, html, callOptions) {
      const resolved = callOptions ? { ...options, ...callOptions } : options;
      safeHTML(targetScope ?? root(), el, html, resolved);
    }

    function safeSetAttribute$1(targetScope, el, name, value, callOptions) {
      const resolved = callOptions ? { ...options, ...callOptions } : options;
      safeSetAttribute(targetScope ?? root(), el, name, value, resolved);
    }

    function boot(bootRoot) {
      bootState?.boot(bootRoot);
    }

    function reset(resetOptions = {}) {
      if (manager) manager.reset();
      if (rootScope) rootScope.dispose();
      if (bootState) bootState.reset();
      clearNamespaces();
      // 仅显式要求时清空 hook 注册表，避免清空用户通过 on/once/register 注册的 hook
      if (resetOptions.clearHooks) registry.clear();
      clearReportQueue(lc);
      rootScope = createScope(lc, null);
      if (options.autoBoot && !options.ssr) bootState?.boot();
    }

    const lc = {
      version: VERSION,
      options,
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
      safeHTML: safeHTML$1,
      safeSetAttribute: safeSetAttribute$1,
      boot,
      reset,
    };

    rootScope = createScope(lc, null);
    scheduler = createScheduler(registry, { lc, logger });
    setInternals(lc, { registry, scheduler, logger });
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

  // 职责：全局挂载（显式调用，模块加载本身无副作用）


  /**
   * 安装全局单例。
   * @param {object} [target] 目标对象
   * @param {object} [instance] 生命周期实例
   * @returns {object} 实例
   */
  function installGlobal(
    target = typeof window !== 'undefined' ? window : globalThis,
    instance = singleton,
  ) {
    if (!target) return instance;
    instance.createLifecycle = createLifecycle;
    instance.VERSION = VERSION;
    target.LC = instance;
    target.LifecycleKit = instance;
    return instance;
  }

  /**
   * 安装全局单例并自动 boot。仅供 IIFE / auto.js 构建入口调用。
   * @param {object} [target] 目标对象
   * @param {object} [instance] 生命周期实例
   * @returns {object} 实例
   */
  function autoInstall(target, instance) {
    const resolved = installGlobal(target, instance);
    resolved.boot();
    return resolved;
  }

  // 职责：自动安装入口（IIFE / auto.js 构建专用，默认导出单例）


  const target = typeof window !== 'undefined' ? window : globalThis;
  autoInstall(target);

  return singleton;

})();
