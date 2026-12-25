// 职责：生命周期工厂

import { createRegistry } from './core/hook-registry.js';
import { createScheduler, isPromise } from './core/scheduler.js';
import { createLogger } from './core/logger.js';
import { HOOK_KINDS, defineHookKind, createHookKindStore } from './core/hook-kind.js';
import { createOnceStore } from './core/once.js';
import {
  handleError,
  configureErrors,
  clearReportQueue,
} from './core/errors.js';
import { configureMetrics } from './core/metrics.js';
import { ELEMENT_ONLY } from './core/symbols.js';
import { setInternals } from './core/internals.js';
import { createScope } from './scope/scope.js';
import { createElementManager } from './dom/element.js';
import { createContract } from './runtime/contract.js';
import { isSSR, isWorker, warnSSR } from './runtime/ssr.js';
import { createBoot } from './api/boot.js';
import { createPropProxy } from './native/attr-proxy.js';
import {
  safeHTML as safeHTMLImpl,
  safeSetAttribute as safeSetAttributeImpl,
} from './native/trusted-types.js';
import { bindViewTransition } from './native/view-transition.js';

/** 库版本。 */
export const VERSION = '0.1.0';

/**
 * 创建生命周期实例。
 * @param {object} [userOptions] Options
 * @returns {object} Lifecycle
 */
export function createLifecycle(userOptions = {}) {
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
  // 实例级隔离状态，避免多实例共享全局可变表导致串号或污染
  const hookKinds = createHookKindStore();
  const onceStore = createOnceStore();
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
    const previous = hadOwn ? target[name] : undefined;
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
    defineHookKind(type, definition.kind ?? 'sync', definition.timeout, hookKinds);
  }

  function element(el, hooks, elementOptions = {}) {
    // SSR/无 el 时创建 root 的子 scope：它进入 rootScope.children，
    // reset() 中 rootScope.dispose() 会递归 dispose 所有子 scope，清理路径明确。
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

  function safeHTML(targetScope, el, html, callOptions) {
    const resolved = callOptions ? { ...options, ...callOptions } : options;
    safeHTMLImpl(targetScope ?? root(), el, html, resolved);
  }

  function safeSetAttribute(targetScope, el, name, value, callOptions) {
    const resolved = callOptions ? { ...options, ...callOptions } : options;
    safeSetAttributeImpl(targetScope ?? root(), el, name, value, resolved);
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
    // 回收本实例的自定义 hook 类型与 once 标记，避免自定义定义无法回收
    hookKinds.clear();
    onceStore.clear();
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
    safeHTML,
    safeSetAttribute,
    boot,
    reset,
  };

  rootScope = createScope(lc, null);
  scheduler = createScheduler(registry, { lc, logger, hookKinds, onceStore });
  setInternals(lc, { registry, scheduler, logger, hookKinds, onceStore });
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

export default singleton;
