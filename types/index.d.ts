// 职责：lifecycle-kit 公共类型声明

export type HookKind = 'sync' | 'deferred' | 'async';
export type HookStatus = 'complete' | 'error' | 'timeout';

export type HookFn<C extends HookContext = HookContext> = (ctx: C) => unknown;
export type HookEntry<C extends HookContext = HookContext> = HookFn<C> | Array<HookFn<C>>;
export type HookMap<C extends HookContext = HookContext> = Record<string, HookEntry<C>>;

export interface HookOptions {
  once?: boolean;
  priority?: number;
  ownerId?: string;
  parentId?: string;
  fatal?: boolean;
}

export interface HookContext {
  signal: AbortSignal;
  onCleanup(fn: () => void): () => void;
  raw?: unknown;
  el?: Element | null;
  state?: { status: string; cancelled: boolean };
  event?: Event;
  meta?: Record<string, unknown>;
  simulated?: boolean;
  [key: string]: unknown;
}

export interface MetricPayload {
  type: string;
  hookId?: number;
  cost: number;
  start?: number;
  end?: number;
  status?: HookStatus;
}

export interface ErrorPayload {
  type?: string;
  hookId?: number;
  element?: Element | null;
  meta?: Record<string, unknown>;
  fatal?: boolean;
  error: unknown;
}

export interface LoggerEvent {
  level: string;
  message: string;
  [key: string]: unknown;
}

export interface LifecycleOptions {
  debug?: boolean;
  ssr?: boolean;
  autoBoot?: boolean;
  hookTimeout?: number;
  /** 单个实例错误队列保留上限，默认 100，超出后丢弃最旧错误以防内存泄漏。 */
  maxErrors?: number;
  domEvents?: boolean;
  eventPrefix?: string;
  trustedTypes?: 'auto' | boolean | 'strict' | 'off';
  trustedTypesPolicyName?: string;
  trustedTypesPolicy?: string;
  clearOnDispose?: boolean;
  onError?: (error: unknown, payload: ErrorPayload) => void;
  onMetric?: (metric: MetricPayload) => void;
  logger?: ((event: LoggerEvent) => void) | { warn: (...args: unknown[]) => void };
}

export interface Scope {
  readonly signal: AbortSignal;
  readonly disposed: boolean;
  parent: Scope | null;
  onCleanup(fn: () => void): () => void;
  setTimeout<TArgs extends unknown[]>(
    fn: (...args: TArgs) => void,
    ms?: number,
    ...args: TArgs
  ): ReturnType<typeof setTimeout>;
  setInterval<TArgs extends unknown[]>(
    fn: (...args: TArgs) => void,
    ms?: number,
    ...args: TArgs
  ): ReturnType<typeof setInterval>;
  addEventListener(
    target: EventTarget,
    type: string,
    fn: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ): void;
  fetch(url: string | URL, options?: RequestInit): Promise<Response>;
  requestIdleCallback(fn: (deadline: IdleDeadline) => void, options?: { timeout?: number }): number;
  postTask<T>(fn: () => T, priority?: 'user-blocking' | 'user-visible' | 'background'): Promise<T>;
  createChild(): Scope;
  /** 从父 scope 的 children 列表移除自身，切断资源释放后的强引用链。 */
  detach(): void;
  removeChild(child: Scope): void;
  /** 释放作用域资源，返回清理期间发生的错误列表（空数组表示全部成功）。 */
  dispose(): unknown[];
}

export interface SafeWriteOptions {
  clearOnDispose?: boolean;
}

export interface ResetOptions {
  /** 是否同时清空通过 on/once/register 注册的 hook，默认 false（保留 hook）。 */
  clearHooks?: boolean;
}

export interface Lifecycle {
  readonly version: string;
  readonly options: LifecycleOptions;

  on<C extends HookContext = HookContext>(
    type: string,
    fn: HookFn<C>,
    options?: HookOptions,
  ): () => void;
  once<C extends HookContext = HookContext>(
    type: string,
    fn: HookFn<C>,
    options?: HookOptions,
  ): () => void;
  register<T extends HookMap>(
    hooks: T,
    options?: HookOptions,
  ): void;
  namespace<T extends Record<string, unknown>>(name: string, hooks: T): T;
  defineHook(type: string, definition: { kind?: HookKind; timeout?: number }): void;

  element(
    el: Element,
    hooks?: HookMap,
    options?: HookOptions,
  ): Scope;
  scopeOf(el: Element): Scope | null;
  props<T extends Record<string, unknown> = Record<string, unknown>>(el: Element): T;
  scope(parent?: Scope): Scope;

  mount(el: Element, props?: unknown): Promise<void>;
  update(el: Element, prevProps: unknown, nextProps: unknown): Promise<void>;
  unmount(el: Element): Promise<void>;

  run(type: string, context?: Record<string, unknown>): unknown;
  runSync(type: string, context?: Record<string, unknown>): unknown[];
  simulate(type: string, context?: Record<string, unknown>): unknown;

  viewTransition(updateFn: () => unknown): Promise<unknown>;

  safeHTML(scope: Scope, el: Element, html: string, options?: SafeWriteOptions): void;
  safeSetAttribute(scope: Scope, el: Element, name: string, value: string, options?: SafeWriteOptions): void;

  boot(root?: unknown): void;
  reset(options?: ResetOptions): void;
}

export declare const VERSION: string;

export declare function createLifecycle(options?: LifecycleOptions): Lifecycle;

export declare function installGlobal(
  target?: object | null,
  instance?: Lifecycle,
): Lifecycle;

export declare function autoInstall(
  target?: object | null,
  instance?: Lifecycle,
): Lifecycle;

declare const singleton: Lifecycle;
export default singleton;
