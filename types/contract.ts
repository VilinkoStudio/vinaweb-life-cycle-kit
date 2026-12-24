// 职责：公共类型契约编译期校验（由 npm run typecheck 执行）
import singleton, {
  VERSION,
  createLifecycle,
  installGlobal,
  autoInstall,
  type HookKind,
  type HookStatus,
  type HookFn,
  type HookEntry,
  type HookMap,
  type HookOptions,
  type HookContext,
  type MetricPayload,
  type ErrorPayload,
  type LoggerEvent,
  type LifecycleOptions,
  type Scope,
  type SafeWriteOptions,
  type ResetOptions,
  type Lifecycle,
} from './index';

const version: string = VERSION;
const options: LifecycleOptions = {
  debug: false,
  ssr: false,
  autoBoot: false,
  hookTimeout: 1000,
  maxErrors: 50,
  domEvents: true,
  eventPrefix: 'lc:',
  trustedTypes: 'auto',
  onError: (_error: unknown, payload: ErrorPayload): void => {
    const _type: string | undefined = payload.type;
    void _type;
  },
  onMetric: (metric: MetricPayload): void => {
    const _cost: number = metric.cost;
    void _cost;
  },
  logger: (event: LoggerEvent): void => {
    const _message: string = event.message;
    void _message;
  },
};

const lc: Lifecycle = createLifecycle(options);
const installed: Lifecycle = installGlobal(null, lc);
const auto: Lifecycle = autoInstall(null, lc);
const singletonCheck: Lifecycle = singleton;

const off: () => void = lc.on('ready', (ctx: HookContext) => {
  const signal: AbortSignal = ctx.signal;
  const cancel: () => void = ctx.onCleanup(() => {});
  void signal;
  void cancel;
});
lc.once('ready', () => {});
lc.register({ ready: [() => {}], custom: () => {} }, { once: false, priority: 10 });
const ns: { foo: number } = lc.namespace('myNs', { foo: 1 });
lc.defineHook('custom', { kind: 'sync' as HookKind, timeout: 100 });

const scope: Scope = lc.scope();
const child: Scope = scope.createChild();
const unregister: () => void = child.onCleanup(() => {});
const cleanup: (fn: () => void) => () => void = child.onCleanup;
const signal: AbortSignal = child.signal;
const disposed: boolean = child.disposed;
const parent: Scope | null = child.parent;
child.setTimeout((a: number, b: string) => { void a; void b; }, 10, 1, 'x');
child.setInterval(() => {}, 10);
child.addEventListener(new EventTarget(), 'x', () => {});
const result: Promise<Response> = child.fetch('/api');
const idle: number = child.requestIdleCallback((deadline: IdleDeadline) => { void deadline; });
const task: Promise<number> = child.postTask(() => 42, 'user-blocking');
const disposeErrors: unknown[] = child.dispose();

const el: Element = document.createElement('div');
const elScope: Scope = lc.element(el, { mount: () => {} });
const found: Scope | null = lc.scopeOf(el);
const props: Record<string, unknown> = lc.props<Record<string, unknown>>(el);
const writeOptions: SafeWriteOptions = { clearOnDispose: true };
lc.safeHTML(elScope, el, '<p>ok</p>', writeOptions);
lc.safeSetAttribute(elScope, el, 'data-x', '1');

const runResult: unknown = lc.run('ready');
const syncResult: unknown[] = lc.runSync('ready');
const simulated: unknown = lc.simulate('ready');
const transition: Promise<unknown> = lc.viewTransition(() => {});
lc.boot();
lc.reset({ clearHooks: true } as ResetOptions);

const kind: HookStatus = 'complete';
const fn: HookFn = () => {};
const entry: HookEntry = [fn];
const map: HookMap = { ready: entry };
const hookOpts: HookOptions = {
  priority: 1,
  once: true,
  ownerId: 'a',
  parentId: 'b',
  fatal: false,
};
const hookCtx: HookContext = { signal, onCleanup: cleanup };

void [
  version, installed, auto, singletonCheck, off, ns, result, idle, task, disposeErrors,
  found, props, runResult, syncResult, simulated, transition, kind, fn, map, hookOpts,
  hookCtx, parent, disposed, unregister,
];
