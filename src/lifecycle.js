// 职责：生命周期工厂

import { createRegistry } from './core/hook-registry.js';
import { createScheduler, isAsyncFunction } from './core/scheduler.js';
import { createLogger } from './core/logger.js';
import { HOOK_KINDS, defineHookKind } from './core/hook-kind.js';
import { handleError, configureErrors } from './core/errors.js';
import { configureMetrics } from './core/metrics.js';
import { createScope } from './scope/scope.js';
import { createElementManager } from './dom/element.js';
import { createContract } from './runtime/contract.js';
import { isSSR, warnSSR } from './runtime/ssr.js';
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

export default singleton;
