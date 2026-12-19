// 职责：lifecycle-kit 公共类型声明

export type HookKind = 'sync' | 'deferred' | 'async';
export type HookStatus = 'complete' | 'error' | 'timeout';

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

export interface LifecycleOptions {
  debug?: boolean;
  ssr?: boolean;
  autoBoot?: boolean;
  hookTimeout?: number;
  domEvents?: boolean;
  eventPrefix?: string;
  trustedTypes?: 'auto' | boolean | 'strict' | 'off';
  trustedTypesPolicyName?: string;
  trustedTypesPolicy?: string;
  clearOnDispose?: boolean;
  onError?: (error: unknown, payload: ErrorPayload) => void;
  onMetric?: (metric: MetricPayload) => void;
  logger?: { warn: (...args: unknown[]) => void };
}

export interface Scope {
  readonly signal: AbortSignal;
  readonly disposed: boolean;
  parent: Scope | null;
  onCleanup(fn: () => void): () => void;
  setTimeout(fn: (...args: unknown[]) => void, ms?: number): ReturnType<typeof setTimeout>;
  setInterval(fn: (...args: unknown[]) => void, ms?: number): ReturnType<typeof setInterval>;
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
  dispose(): void;
}

export interface SafeWriteOptions {
  clearOnDispose?: boolean;
}

export interface Lifecycle {
  readonly version: string;
  readonly options: LifecycleOptions;

  on(type: string, fn: (ctx: HookContext) => unknown, options?: HookOptions): () => void;
  once(type: string, fn: (ctx: HookContext) => unknown, options?: HookOptions): () => void;
  register(hooks: Record<string, ((ctx: HookContext) => unknown) | Array<(ctx: HookContext) => unknown>>, options?: HookOptions): void;
  namespace(name: string, hooks: unknown): unknown;
  defineHook(type: string, definition: { kind?: HookKind; timeout?: number }): void;

  element(el: Element, hooks?: Record<string, ((ctx: HookContext) => unknown) | Array<(ctx: HookContext) => unknown>>, options?: HookOptions): Scope;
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
  reset(): void;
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
