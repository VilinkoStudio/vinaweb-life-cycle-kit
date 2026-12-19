# lifecycle-kit

> 现代原生 HTML 生命周期调度库
>
> 本文档既是对人类的说明，也是**给 AI Agent 的执行规范**。按本文档逐模块实现即可产出完整可用的库。

---

## 0. 给 AI Agent 的执行须知

- **本 README 是唯一的实现契约**。所有函数签名、导出名、钩子类型必须与本文档完全一致，不要自行改名。
- **按第 5 节的实现路线图顺序施工**。每个阶段产出的模块必须能独立通过该阶段列出的验收点，再进入下一阶段。
- **严禁违反第 2 节的"硬约束"**。这些约束是库的立身之本，违反任何一条都会让库失去意义。
- 遇到文档未覆盖的细节，**优先生成最小可工作的实现 + `TODO` 注释**，不要自行发明新的抽象。
- 所有模块使用 **ESM**（`import`/`export`）；打包产物由第 6 节的构建配置生成，源码不写打包逻辑。
- 每个模块顶部必须有一行注释说明"职责"，不超过 20 字。

---

## 1. 项目概述

`lifecycle-kit` 是一个零依赖的生命周期调度库，覆盖三大场景：

1. **经典生命周期**：文档就绪、资源加载、页面可见性、卸载前确认、元素创建/挂载/卸载。
2. **现代原生 HTML 能力**：Popover API、`<dialog>` + Top-layer、`command` 属性、View Transitions、`scheduler.postTask`、`content-visibility`、`customElements.whenDefined`、`inert`、Trusted Types。
3. **跨框架契约**：提供 `mount / update / unmount` 最小契约，Vue/React 适配器基于它实现。

**核心设计哲学**：**hook 只做业务，scheduler 管调度，scope 管清理，adapter 管平台**。库**不自管状态机**——浏览器原生能力的状态机由浏览器管，库只做事件桥接。

---

## 2. 硬约束（违反任何一条 = 实现错误）

| # | 约束 | 说明 |
|---|---|---|
| C1 | **Hook 必须分三态** | `sync`（同步执行）、`deferred`（同步触发+微任务执行异步部分）、`async`（返回 Promise）。每个 hook 类型必须声明 kind，见 §4.2。 |
| C2 | **同步钩子绝不 await** | `popoverOpen/dialogClose/visibilityChange/attributeChanged/focusIn/beforeLeave/pageUnload` 等必须同步完成。调度器对 async 函数必须 `warn` + 跳过。 |
| C3 | **`deferred` 是默认 kind** | `connectedCallback` 不能 await。`mount/create/unmount/remount` 默认 `deferred`：同步钩子立刻执行，async 钩子进 `queueMicrotask`，事件回调栈立即返回。 |
| C4 | **元素状态机必须存在** | 每个元素有 `status: idle → sync_done → async_pending → ready → unmounted`，用于防止 `mount` 重复触发、`remount` 误触发、async 钩子结果污染已卸载元素。 |
| C5 | **`disconnectedCallback` 必须 `scope.dispose()`** | 所有 timer/listener/fetch/observer 挂在 scope 上，dispose 一次性清理。**禁止手写 `removeEventListener`**，统一用 `AbortController.signal`。 |
| C6 | **async 钩子必须检查 `ctx.state.cancelled`** | `disconnectedCallback` 里设 `cancelled = true`，async 钩子在 await 之后检查此标志丢弃过期结果。 |
| C7 | **`beforeunload` 必须同步返回值** | 只有返回非空字符串才阻止离开。async hook 在此 hook 中**一律 warn 跳过**。`pagehide` 作为兜底同步清理。 |
| C8 | **观察器必须在 unmount 时 disconnect** | `MutationObserver` / `ResizeObserver` / `IntersectionObserver` 必须挂在 `scope.onCleanup()` 上。 |
| C9 | **DOM 写入必须走 Trusted Types 策略** | 库不暴露 `innerHTML`。用户通过 `lc.safeHTML()` / `lc.safeSetAttribute()` 写 DOM。 |
| C10 | **库不自管状态机** | `command` 按钮控制 dialog/popover 的开关由浏览器完成；库只监听 `toggle`/`close`/`cancel` 等事件并转换为 hook 调用。 |
| C11 | **`toggle` 事件用捕获阶段监听** | `toggle` 事件不冒泡，必须 `addEventListener('toggle', fn, true)` 或在每个元素上单独挂。 |
| C12 | **`inert` 施加在 top-layer 元素的兄弟上** | 不是施加在 top-layer 元素自身上——top-layer 元素是 body 直接子元素，正常流内容是其兄弟。 |
| C13 | **cleanup 单个抛错不影响后续** | 每个 cleanup 独立 `try/catch`，错误走 `handleError` 上报。 |
| C14 | **`once` 用 `WeakMap` 存标记** | 不要挂在元素属性上（会被外部覆盖）。`WeakMap<Element, Set<hookId>>` 随元素回收自动失效。 |
| C15 | **SSR 时 `ready` 立即执行** | 服务端没有 DOM，`ready` 不能跳过，必须立即执行等价逻辑。所有 DOM 相关钩子在 SSR 时注册为 no-op + warn。 |

---

## 3. 目录结构

```
lifecycle-kit/
├── package.json
├── LICENSE
├── CHANGELOG.md
├── rollup.config.js
├── auto.js                         # 构建产物（由 src/ 生成，勿手工编辑）
├── src/
│   ├── index.js                    # 纯 ESM/CJS 入口，无副作用、不自动 boot
│   ├── auto-entry.js               # IIFE / auto.js 专用自动安装入口
│   ├── lifecycle.js                # createLifecycle 工厂与默认单例
│   ├── api/
│   │   ├── global.js               # window.LC / window.LifecycleKit（IIFE 用）
│   │   ├── declarative.js          # data-lc-* 声明式属性解析
│   │   ├── events.js               # CustomEvent 桥接（lc:* 事件）
│   │   └── boot.js                 # 自动 boot + MutationObserver 动态绑定
│   ├── core/
│   │   ├── scheduler.js            # 调度器：三态执行、排序、错误、打点
│   │   ├── hook-registry.js        # 钩子表：type -> List<hook>
│   │   ├── hook-kind.js            # hook 类型 -> kind 映射表
│   │   ├── order.js                # 优先级 + 父子方向排序
│   │   ├── once.js                 # 只执行一次标记（WeakMap）
│   │   ├── errors.js               # 错误捕获与上报
│   │   ├── metrics.js              # 耗时打点（含 status）
│   │   ├── symbols.js              # 内部 Symbol 约定
│   │   └── logger.js               # 调试日志
│   ├── scope/
│   │   ├── scope.js                # 副作用作用域（核心）
│   │   ├── timers.js               # setTimeout/setInterval 托管
│   │   ├── listeners.js            # addEventListener 托管
│   │   └── requests.js             # fetch + AbortController 托管
│   ├── runtime/
│   │   ├── element-state.js        # 元素状态机
│   │   ├── async-hook.js           # withTimeout / runSeries / runParallel
│   │   ├── ssr.js                  # SSR 支持
│   │   └── contract.js             # mount/update/unmount 契约
│   ├── dom/
│   │   ├── ready.js                # 文档就绪
│   │   ├── resources.js            # 资源加载完成
│   │   ├── visibility.js           # Page Visibility
│   │   ├── unload.js               # beforeunload + pagehide 双兜底
│   │   ├── element.js              # 元素创建/挂载/卸载
│   │   └── upgrade.js              # 自定义元素升级
│   └── native/
│       ├── popover.js              # Popover API
│       ├── dialog.js               # <dialog> + Top-layer
│       ├── command.js              # command 属性
│       ├── idle.js                 # requestIdleCallback
│       ├── posttask.js             # scheduler.postTask
│       ├── view-transition.js      # View Transitions API
│       ├── streaming.js            # 声明式局部更新
│       ├── content-vis.js          # content-visibility
│       ├── attr-proxy.js           # 非字符串属性代理
│       ├── observers.js            # Resize/Intersection 统一托管
│       ├── trusted-types.js        # Trusted Types 安全封装
│       ├── lazy.js                 # loading="lazy" 资源
│       ├── picture.js              # <picture> + srcset
│       ├── module.js               # modulepreload + 动态 import
│       ├── a11y.js                 # inert + 焦点管理（WeakMap 归属）
│       ├── visibility.js           # dom/visibility.js 的 re-export
│       ├── unload.js               # dom/unload.js 的 re-export
│       └── upgrade.js              # dom/upgrade.js 的 re-export
├── types/
│   └── index.d.ts                  # TypeScript 类型声明
├── .github/workflows/ci.yml
├── CONTRIBUTING.md
└── SECURITY.md
```

---

## 4. 接口规格

### 4.1 主入口 `src/index.js`

```js
export { createLifecycle, VERSION } from './lifecycle.js';
export { default } from './lifecycle.js';   // 默认导出单例
export { installGlobal, autoInstall } from './api/global.js'; // 显式全局安装
```

**导入该入口不产生任何副作用**：不会挂载 `window.LC`，也不会自动 `boot`。
需要全局单例时显式调用 `installGlobal()` / `autoInstall()`；IIFE / `auto.js`
由 `src/auto-entry.js` 自动完成安装。

**`createLifecycle(options)` 返回的实例必须暴露以下 API**：

```js
interface Lifecycle {
  // ---- 注册 ----
  on(type, fn, options?): () => void;        // 返回卸载函数
  once(type, fn, options?): () => void;
  register(hooksMap, options?): void;        // { ready: [fn1, fn2], mount: fn }
  namespace(name, hooks): void;              // 注册到 window[name]，供 data-lc-* 引用
  defineHook(type, { kind, timeout, sync }): void;  // 用户自定义 hook 类型

  // ---- 元素级 ----
  element(el, hooks, options?): Scope;       // 绑定元素生命周期，返回 scope
  scopeOf(el): Scope | null;
  props(el): Proxy;                          // 非字符串属性代理

  // ---- Scope ----
  scope(parent?): Scope;

  // ---- 契约 ----
  mount(el, props?): Promise<void>;
  update(el, prevProps, nextProps): Promise<void>;
  unmount(el): Promise<void>;

  // ---- 手动触发 ----
  run(type, context): any;
  runSync(type, context): any;
  simulate(type, context): any;

  // ---- 过渡 ----
  viewTransition(updateFn): Promise;

  // ---- 安全 ----
  safeHTML(scope, el, html, callOptions?): void;          // clearOnDispose:false 保留内容
  safeSetAttribute(scope, el, name, value, callOptions?): void;

  // ---- 生命周期 ----
  boot(root?): void;
  reset(): void;

  // ---- 内部访问（供模块使用）----
  _registry: Registry;
  _scheduler: Scheduler;
  options: Options;
}

interface Options {
  debug?: boolean;           // 默认 false
  ssr?: boolean;             // 自动检测 typeof window === 'undefined'
  autoBoot?: boolean;        // 默认 true
  hookTimeout?: number;      // 默认 3000
  domEvents?: boolean;       // 默认 true，是否 emit lc:* CustomEvent
  onError?: (err, ctx) => void;
  onMetric?: (metric) => void;
  logger?: (event) => void;  // 自定义日志函数
}
```

### 4.2 Hook 类型与 kind 映射表 `src/core/hook-kind.js`

**必须精确包含以下映射**（`?? 'sync'` 作为兜底）：

```js
export const HOOK_KINDS = {
  // ---- 严格同步（原生事件回调栈内）----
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

  // ---- deferred（同步触发 + 微任务执行异步部分）----
  create: 'deferred',
  mount: 'deferred',
  remount: 'deferred',
  unmount: 'deferred',
  update: 'deferred',
  upgraded: 'deferred',

  // ---- async（返回 Promise）----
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
```

### 4.3 Scope API `src/scope/scope.js`

```js
interface Scope {
  readonly signal: AbortSignal;
  readonly disposed: boolean;

  onCleanup(fn): () => void;
  setTimeout(fn, ms): number;
  setInterval(fn, ms): number;
  addEventListener(target, type, fn, options?): void;
  fetch(url, options?): Promise<Response>;
  requestIdleCallback(fn, options?): number;
  postTask(fn, priority): Promise;

  createChild(): Scope;
  dispose(): void;
}
```

**关键实现约束**：

- 内部维护 `cleanups: Function[]`、`children: Scope[]`、`controller: AbortController`、`disposed: boolean`。
- `addEventListener` 必须用 `{ ...options, signal: controller.signal }`，不手动 remove。
- `fetch` 必须 `{ ...options, signal: controller.signal }`。
- `dispose()` 顺序：**先 `children.forEach(c => c.dispose())`，再 `controller.abort()`，最后 `cleanups.reverse().forEach(fn => try { fn() } catch(e) { handleError(e) })`**。
- 幂等：`disposed` 为 true 直接 return。
- `createChild()` 必须把 child 加入 `children` 数组。

### 4.4 元素状态机 `src/runtime/element-state.js`

```js
export const ElemStatus = {
  IDLE: 'idle',
  SYNC_DONE: 'sync_done',
  ASYNC_PENDING: 'async_pending',
  READY: 'ready',
  ERROR: 'error',
  UNMOUNTED: 'unmounted',
};

export function getState(el): { status, cancelled, asyncPromise? };
export function transition(el, next): boolean;
export function resetState(el): void;
```

**状态流转规则**（`transition` 必须校验）：

- `IDLE → SYNC_DONE`：首次 mount 同步钩子执行完。
- `SYNC_DONE → ASYNC_PENDING`：deferred 异步钩子开始。
- `ASYNC_PENDING → READY`：所有异步钩子完成且 `cancelled !== true`。
- `* → UNMOUNTED`：`disconnectedCallback`。
- `UNMOUNTED → IDLE → SYNC_DONE`：再次 connected（触发 remount）。
- `READY` 状态下再次 connected **必须**触发 `remount`，不能触发 `mount`。
- `ASYNC_PENDING → READY` 时若 `cancelled === true`，**丢弃结果不转 READY**。

### 4.5 调度器 `src/core/scheduler.js`

```js
export function createScheduler(registry, options) {
  return {
    run(type, context),       // 按 kind 执行
    runSync(type, context),   // 强制同步，async hook 跳过
    sortHooks(type),          // 排序
  };
}
```

**`run(type, context)` 必须按 kind 分三条路径**：

**`sync` 路径**：
```
hooks = sortHooks(type)
for each hook:
  if isAsyncFunction(hook.fn): warn(); continue
  try { result = hook.fn(context) } catch(e) { handleError(e, ctx) }
  emitMetric({ type, hookId, cost })
  emitBridgeEvent(type, context)   // → lc:* CustomEvent
return results
```

**`deferred` 路径**：
```
hooks = sortHooks(type)
tail = []
for each hook:
  try:
    r = hook.fn(context)
    if isPromise(r): tail.push(r)
    else results.push(r)
  catch(e): handleError
if tail.length:
  queueMicrotask(() => Promise.allSettled(tail).then(report errors))
return results
```

**`async` 路径**：`return runSeries(hooks, context)`（返回 Promise）。

**排序规则**（`sortHooks`）：
1. `priority` 升序（默认 100）
2. 父子深度（direction 由 hook 类型决定：`create/mount` 用 `down`，`unmount` 用 `up`）
3. 注册顺序（稳定）

**父子关系**通过 `hook.options.ownerId` 与 `hook.options.parentId` 维护，不用 DOM 结构推断（跨框架）。

### 4.6 错误与打点

**`core/errors.js`**：
```js
export function handleError(err, ctx): void;
// ctx: { type, hookId?, element?, meta?, fatal? }
// 必须调用 options.onError(err, payload)
// 必须写入 reportQueue
// fatal: true 时重新抛出
```

**`core/metrics.js`**：
```js
export function emitMetric({ type, hookId, cost, start, end }): void;
// 调用 options.onMetric(metric)
// debug 模式下 console.table
```

### 4.7 声明式属性表 `src/api/declarative.js`

**必须支持以下属性**：

| 属性 | 映射 hook | 值解析 |
|---|---|---|
| `data-lc-ready` | `ready` | `window[fnName]` |
| `data-lc-mount` | `mount` | 同上 |
| `data-lc-unmount` | `unmount` | 同上 |
| `data-lc-popover` | `popoverOpen` + `popoverClose` | 对象（含两个函数） |
| `data-lc-dialog` | `dialogOpen` + `dialogClose` + `dialogCancel` | 对象 |
| `data-lc-command` | `command` | 函数 |
| `data-lc-lazy` | `resourceLoaded` | 函数 |
| `data-lc-visibility` | `visibilityChange` | 函数 |
| `data-lc-before-leave` | `beforeLeave` | 函数 |
| `data-lc-once` | — | `"true"` → 该元素所有 hook 加 `once: true` |
| `data-lc-priority` | — | 数字，默认 100 |

**`resolveRef(name)` 必须支持点路径**：`"user.initCard"` → `window.user.initCard`。

### 4.8 原生能力模块规格

以下每个 `native/*.js` 模块必须导出 `bind<Name>(root, lc)` 函数，并满足其"实现要点"。

#### `native/popover.js`
```js
export function bindPopover(root, lc) {
  // 捕获阶段监听 toggle（关键：toggle 不冒泡）
  root.addEventListener('toggle', (e) => {
    if (!e.target.hasAttribute('popover')) return;
    const type = e.newState === 'open' ? 'popoverOpen' : 'popoverClose';
    lc.run(type, { el: e.target, state: e.newState, source: e.source });
    // 联动 inert
    if (e.newState === 'open') applyInertBackground(e.target, lc);
    else removeInertBackground(e.target, lc);
  }, true);
  lc.scope().onCleanup(() => { /* signal 已处理 */ });
}
```

#### `native/dialog.js`
```js
export function bindDialog(root, lc) {
  // close 事件（不可取消）
  root.addEventListener('close', (e) => {
    if (e.target.tagName !== 'DIALOG') return;
    lc.run('dialogClose', { el: e.target, returnValue: e.target.returnValue });
  }, true);

  // cancel 事件（ESC 触发，可 preventDefault）
  root.addEventListener('cancel', (e) => {
    if (e.target.tagName !== 'DIALOG') return;
    const results = lc.runSync('dialogCancel', { el: e.target, event: e });
    // 推荐只 return true，库会统一 preventDefault
    if (results.some(r => r === true)) e.preventDefault();
  }, true);

  // backdrop 点击：必须排除点击 dialog 自身的空白区
  root.addEventListener('click', (e) => {
    const el = e.target;
    if (!el || el.tagName !== 'DIALOG') return;
    const rect = el.getBoundingClientRect();
    const x = e.clientX, y = e.clientY;
    const isBackdrop = !!rect && Number.isFinite(x) && Number.isFinite(y) &&
      (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom);
    if (isBackdrop) {
      lc.run('dialogBackdropClick', { el, event: e, raw: e, isBackdrop: true });
    }
  }, true);
}
```

#### `native/command.js`
```js
export function bindCommand(root, lc) {
  root.addEventListener('click', (e) => {
    const btn = e.target.closest?.('button[command]');
    if (!btn) return;
    const commandFor = btn.getAttribute('commandfor');
    lc.run('command', {
      el: btn,
      command: btn.getAttribute('command'),
      target: commandFor ? document.getElementById(commandFor) : null,
      event: e,
    });
  }, true);
}
```

#### `native/visibility.js`
```js
export function bindVisibility(lc) {
  document.addEventListener('visibilitychange', () => {
    const hidden = document.visibilityState === 'hidden';
    lc.run('visibilityChange', { hidden });
    lc.run(hidden ? 'pageHide' : 'pageRestore', { hidden });
  });
}
```

#### `native/idle.js`
```js
export function scheduleIdle(lc, fn, options) {
  const scope = lc.scope();
  const id = requestIdleCallback((deadline) => {
    lc.run('idle', { deadline, fn });
  }, options);
  scope.onCleanup(() => cancelIdleCallback(id));
  return id;
}
```

#### `native/posttask.js`
```js
export function postTask(lc, fn, priority = 'user-visible') {
  if (!window.scheduler?.postTask) {
    // 降级
    const p = priority === 'user-blocking' ? queueMicrotask
            : priority === 'background'   ? (f => setTimeout(f, 0))
            : (f => Promise.resolve().then(f));
    return new Promise(r => p(() => r(fn())));
  }
  const controller = new AbortController();
  lc.scope().onCleanup(() => controller.abort());
  const typeMap = {
    'user-blocking': 'taskUserBlocking',
    'user-visible':  'taskUserVisible',
    'background':    'taskBackground',
  };
  return scheduler.postTask((arg) => {
    lc.run(typeMap[priority], { arg });
    return fn();
  }, { priority, signal: controller.signal });
}
```

#### `native/view-transition.js`
```js
export function bindViewTransition(lc) {
  lc.viewTransition = async (updateFn) => {
    if (!document.startViewTransition) {
      lc.run('transitionUpdate', { updateFn });
      return updateFn();
    }
    const transition = document.startViewTransition(async () => {
      lc.run('beforeTransition', { updateFn });
      const result = await updateFn();
      lc.run('transitionUpdate', { updateFn, result });
      return result;
    });
    await transition.finished;
    lc.run('afterTransition', { updateFn });
  };
}
```

#### `native/attr-proxy.js`
```js
const proxyMap = new WeakMap();

export function createPropProxy(el, lc) {
  const target = {};
  const proxy = new Proxy(target, {
    set(t, key, value) {
      const oldVal = t[key];
      if (Object.is(oldVal, value)) return true;
      t[key] = value;
      queueMicrotask(() => {
        lc.run('propChanged', { el, prop: key, oldValue: oldVal, newValue: value });
      });
      return true;
    },
  });
  proxyMap.set(el, proxy);
  return proxy;
}

export function getPropProxy(el) { return proxyMap.get(el); }
```

#### `native/observers.js`
```js
export function observeResize(el, lc) {
  const scope = lc.scopeOf(el) ?? lc.scope();
  const ro = new ResizeObserver(entries => {
    lc.run('resized', { el, entries });
  });
  ro.observe(el);
  scope.onCleanup(() => ro.disconnect());
}

export function observeIntersection(el, lc, options) {
  const scope = lc.scopeOf(el) ?? lc.scope();
  const io = new IntersectionObserver(entries => {
    lc.run('intersected', { el, entries });
  }, options);
  io.observe(el);
  scope.onCleanup(() => io.disconnect());
}
```

#### `native/trusted-types.js`
```js
let policy = null;
if (typeof window !== 'undefined' && window.trustedTypes) {
  policy = trustedTypes.createPolicy('lifecycle-kit', {
    createHTML: (s) => s,     // 如需过滤，在此扩展
    createScriptURL: (s) => s,
  });
}

export function safeHTML(scope, el, html) {
  const content = policy ? policy.createHTML(html) : html;
  el.innerHTML = content;
  scope.onCleanup(() => { el.innerHTML = ''; });
}

export function safeSetAttribute(scope, el, name, value) {
  el.setAttribute(name, value);
  scope.onCleanup(() => el.removeAttribute(name));
}
```

#### `native/unload.js`
```js
export function bindUnload(lc) {
  let leaving = false;

  window.addEventListener('beforeunload', (e) => {
    const results = lc.runSync('beforeLeave', { event: e });
    if (results.some(r => typeof r === 'string' && r) || e.defaultPrevented) {
      e.preventDefault();
      e.returnValue = '';
      return '';
    }
  });

  window.addEventListener('pagehide', (e) => {
    if (leaving) return;
    leaving = true;
    lc.runSync('pageUnload', { persisted: e.persisted });
    lc.scope().dispose();      // 同步 dispose
  });

  window.addEventListener('pageshow', (e) => {
    if (e.persisted) {
      leaving = false;
      lc.run('pageRestore', { persisted: true });
    }
  });
}
```

#### `native/a11y.js`
```js
export function applyInertBackground(topEl, lc) {
  [...document.body.children].forEach(el => {
    if (el === topEl || el.hasAttribute('inert')) return;
    el.setAttribute('inert', '');
    el._lcInertBy = topEl;
    lc.run('inertApplied', { el, by: topEl });
  });
}

export function removeInertBackground(topEl, lc) {
  document.querySelectorAll('[inert]').forEach(el => {
    if (el._lcInertBy !== topEl) return;
    el.removeAttribute('inert');
    delete el._lcInertBy;
    lc.run('inertRemoved', { el, by: topEl });
  });
}

export function bindFocus(lc) {
  document.addEventListener('focusin', (e) => {
    lc.run('focusIn', { el: e.target });
  }, true);
  document.addEventListener('focusout', (e) => {
    lc.run('focusOut', { el: e.target, related: e.relatedTarget });
  }, true);
  // autofocus 接管顺序：MutationObserver 检测新增 [autofocus]
  const mo = new MutationObserver(muts => {
    for (const m of muts) {
      m.addedNodes.forEach(node => {
        if (node.nodeType !== 1) return;
        const auto = node.matches?.('[autofocus]') ? node
                  : node.querySelector?.('[autofocus]');
        if (auto) queueMicrotask(() => lc.run('autoFocused', { el: auto }));
      });
    }
  });
  mo.observe(document.body, { childList: true, subtree: true });
  lc.scope().onCleanup(() => mo.disconnect());
}
```

#### `native/upgrade.js`
```js
export function waitForUpgrade(tagName, lc) {
  if (!window.customElements) return Promise.resolve();
  const promise = customElements.whenDefined(tagName);
  promise.then(() => lc.run('upgraded', { tagName }));
  return promise;
}
```

#### `native/lazy.js`
```js
export function bindLazy(root, lc) {
  root.querySelectorAll('img[loading="lazy"], iframe[loading="lazy"]').forEach(el => {
    if (el.complete) return;
    el.addEventListener('load', () => {
      lc.run('resourceLoaded', { el, type: el.tagName.toLowerCase() });
    }, { once: true, signal: lc.scope().signal });
  });
}
```

#### `native/picture.js`
```js
export function bindPicture(root, lc) {
  root.querySelectorAll('picture source').forEach(source => {
    const media = source.getAttribute('media');
    if (!media) return;
    const mql = window.matchMedia(media);
    const handler = (e) => lc.run('mediaChanged', { media, matches: e.matches });
    mql.addEventListener('change', handler);
    lc.scope().onCleanup(() => mql.removeEventListener('change', handler));
  });
}
```

#### `native/module.js`
```js
export function preloadModule(url, lc) {
  const link = document.createElement('link');
  link.rel = 'modulepreload';
  link.href = url;
  link.addEventListener('load', () => lc.run('moduleLoaded', { url }));
  document.head.appendChild(link);
}

export function importModule(url, lc) {
  return import(url).then(m => {
    lc.run('moduleLoaded', { url, module: m });
    return m;
  });
}
```

#### `native/streaming.js`
```js
export function bindStreaming(root, lc) {
  const mo = new MutationObserver(muts => {
    for (const m of muts) {
      m.addedNodes.forEach(node => {
        if (node.nodeType !== 1) return;
        if (node.hasAttribute?.('data-patch')) {
          lc.run('patchApplied', { el: node });
        }
      });
    }
  });
  mo.observe(root, { childList: true, subtree: true });
  lc.scope().onCleanup(() => mo.disconnect());
}
```

#### `native/content-vis.js`
```js
export function bindContentVis(root, lc) {
  // 优先使用原生事件：CSS 文件、内联 style 或类名设置的 content-visibility 均可触发
  if ('oncontentvisibilityautostatechange' in Element.prototype) {
    lc.scope().addEventListener(root, 'contentvisibilityautostatechange', (e) => {
      lc.run(e.started ? 'contentRender' : 'contentUnrender', { el: e.target, raw: e });
    }, true);
    return;
  }
  // 旧浏览器回退：依赖内联 style 或 .content-vis 类名
  const io = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      const el = entry.target;
      if (entry.isIntersecting) lc.run('contentRender', { el });
      else lc.run('contentUnrender', { el });
    });
  });
  root.querySelectorAll('[style*="content-visibility"], .content-vis').forEach(el => {
    io.observe(el);
  });
  lc.scope().onCleanup(() => io.disconnect());
}
```

---

## 5. 实现路线图（按阶段施工）

### 阶段 1：核心骨架（可独立测试）

**产出**：`core/*` + `scope/scope.js` + `runtime/element-state.js`

**验收**：
- `createLifecycle()` 返回的实例具备 §4.1 的全部 API 签名。
- `lc.on('mount', fn)` 后 `lc.run('mount', ctx)` 会调用 `fn`。
- `lc.on('mount', async fn)` 后 `lc.run('mount', ctx)` **立即返回**（deferred），`fn` 的异步部分进入微任务。
- `lc.scope().setTimeout(fn, 100)` 后 `scope.dispose()` 会 `clearTimeout`。
- `scope.createChild()` 后 `parent.dispose()` 会先 dispose 子 scope。
- `lc.on('mount', fn, { once: true })` 二次 `run` 不调用 `fn`。
- `handleError` 被调用时 `options.onError` 被调用。
- `emitMetric` 被调用时 `options.onMetric` 被调用。

### 阶段 2：DOM 钩子

**产出**：`dom/ready.js`、`dom/visibility.js`、`dom/unload.js`、`dom/element.js`、`dom/resources.js`、`dom/upgrade.js`

**验收**：
- `<div data-lc-mount="foo">` 在 `LC.boot()` 后调用 `window.foo`。
- `visibilitychange` 触发 `visibilityChange` + `pageHide`/`pageRestore`。
- `beforeunload` 中 `lc.on('beforeLeave', () => 'confirm')` 触发非空 `e.returnValue`。
- 元素 `connected` → `mount`，`disconnected` → `unmount`，再 connected → `remount`。
- `pagehide` 只触发 `pageUnload`，**不得 dispose 根 scope**；bfcache `pageshow({persisted:true})` 后所有原生桥接仍有效。

### 阶段 3：原生能力（一）

**产出**：`native/popover.js`、`native/dialog.js`、`native/command.js`、`native/a11y.js`

**验收**：
- `<div popover>` 的 `showPopover()` 触发 `popoverOpen`，`hidePopover()` 触发 `popoverClose`。
- `<dialog>` 的 `showModal()` 触发 `dialogOpen`，ESC 触发 `dialogCancel`（可被 `preventDefault` 阻止），关闭后触发 `dialogClose`。
- `command="show-modal"` 按钮点击触发 `command` hook，`ctx.target` 为对应 dialog。
- popover 打开时 body 的其他直接子元素被设置 `inert`，关闭后移除。

### 阶段 4：原生能力（二）

**产出**：`native/idle.js`、`native/posttask.js`、`native/view-transition.js`、`native/attr-proxy.js`、`native/observers.js`

**验收**：
- `lc.viewTransition(async () => {...})` 依次调用 `beforeTransition`（async kind，会等待完成）→ 用户 updateFn → `transitionUpdate` → `afterTransition`。
- `lc.props(el).checked = true` 同步写回 `el.checked` 并触发 `propChanged`，同一 tick 内多次赋值只触发一次。
- `ResizeObserver` 挂载的 `resized` 钩子在 `disconnectedCallback` 后不再触发。

### 阶段 5：原生能力（三）

**产出**：`native/trusted-types.js`、`native/lazy.js`、`native/picture.js`、`native/module.js`、`native/streaming.js`、`native/content-vis.js`、`native/upgrade.js`

**验收**：
- `lc.safeHTML(scope, el, '<p>hi</p>')` 在启用 Trusted Types 的环境下走 policy，`el.innerHTML` 为 `<p>hi</p>`。
- `loading="lazy"` 图片 `load` 后触发 `resourceLoaded`。
- `customElements.define` 的异步注册后触发 `upgraded`。

### 阶段 6：SSR + 契约 + 构建

**产出**：`runtime/ssr.js`、`runtime/contract.js`、`api/global.js`、`api/boot.js`、`api/events.js`、`package.json`

**验收**：
- `typeof window === 'undefined'` 时 `createLifecycle()` 不抛错，`ready` 钩子立即执行。
- `lc.mount/update/unmount` 三个方法可用于框架适配器。
- `window.LC` 存在且 `LC.version` 有值。
- `LC.boot()` 幂等，重复调用不重复绑定。
- 构建产物支持 ESM + IIFE。

---

## 6. 构建配置

**`package.json`**（生成此文件）：

```json
{
  "name": "lifecycle-kit",
  "version": "0.1.0",
  "type": "module",
  "main": "dist/lifecycle-kit.cjs",
  "module": "dist/lifecycle-kit.esm.js",
  "browser": "dist/lifecycle-kit.iife.js",
  "exports": {
    ".": {
      "import": "./dist/lifecycle-kit.esm.js",
      "require": "./dist/lifecycle-kit.cjs",
      "browser": "./dist/lifecycle-kit.iife.js"
    }
  },
  "files": ["dist", "src"],
  "scripts": {
    "build": "rollup -c",
    "test": "node --test test/*.test.js",
    "dev": "rollup -c -w"
  },
  "devDependencies": {
    "rollup": "^4.0.0",
    "@rollup/plugin-node-resolve": "^15.0.0",
    "@rollup/plugin-terser": "^0.4.0"
  }
}
```

**`rollup.config.js`**（生成此文件）：

- 输入：`src/index.js` + `src/api/global.js`
- 输出三份：`esm` / `cjs` / `iife`（`name: 'LifecycleKit'`）
- `iife` 走 terser，其他保留注释。

---

## 7. 全局代码约定

### 7.1 命名

- 公共 API：camelCase，动词开头（`createLifecycle`、`bindPopover`、`scheduleIdle`）。
- hook 类型：camelCase，无前缀（`popoverOpen`、`dialogCancel`、`pageHide`）。
- 事件桥接：`lc:` 前缀 + hook 类型（`lc:popoverOpen`）。
- 内部导出：`_` 前缀（`_registry`、`_scheduler`）。
- 常量：UPPER_SNAKE（`ElemStatus`、`HOOK_KINDS`）。

### 7.2 注释

- 每个模块顶部：`// 职责：<一句话>`
- 每个导出函数：JSDoc 注释，含 `@param` / `@returns`。
- 硬约束相关的代码：`// 约束 C3：deferred 路径...`

### 7.3 错误处理

- 所有 `catch` 必须调 `handleError(e, { type, hookId, context })`，**禁止裸 `catch` 后 `console.log`**。
- 用户钩子抛错后**不中断**同类型其他钩子，除非 hook 标记 `fatal: true`。

### 7.4 测试

- 使用 `node:test` 内置测试框架。
- 每个模块至少 3 个用例：正常路径、异常路径、清理路径。
- 测试 DOM 相关模块时用 `happy-dom`（`npm i -D happy-dom`）或 mock。

### 7.5 依赖

- **运行时零依赖**。`package.json` 的 `dependencies` 必须为空。
- `devDependencies` 仅 `rollup` + 插件 + `happy-dom`。

---

## 8. 完成标准（Definition of Done）

一个模块被认为"完成"当且仅当：

- [ ] 文件存在且路径符合 §3。
- [ ] 顶部有职责注释。
- [ ] 导出签名与 §4 完全一致。
- [ ] 满足 §2 中相关的硬约束。
- [ ] 有至少 3 个测试用例且通过。
- [ ] `npm run build` 无警告。
- [ ] `npm test` 全绿。

整个库被认为"完成"当且仅当 §5 的 6 个阶段**全部**验收通过，且第 8 节所有检查项为勾选状态。

---

## 9. 快速开始

**对用户**：

```html
<script src="https://unpkg.com/lifecycle-kit/dist/lifecycle-kit.iife.js"></script>
<script>
  LC.on('mount', ({ el }) => console.log('mounted', el));
  LC.on('popoverOpen', ({ el }) => console.log('popover', el.id));
</script>

<div data-lc-mount="initCard">...</div>
<div popover id="menu">...</div>
```

**对 AI Agent**：直接从 §5 阶段 1 开始，按 §4 的签名逐个文件实现。**不要跳阶段**，每个阶段跑通验收再继续。不要启动调试页面，仅编写文件