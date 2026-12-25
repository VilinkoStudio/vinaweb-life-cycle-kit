# VinaWeb Lifecycle Kit

这是一个零运行时依赖的浏览器生命周期调度库，用统一的 hook 模型处理页面生命周期、元素生命周期和原生能力桥接，并提供调度顺序、错误隔离、耗时统计和副作用清理。

[English](README.en.md) · [更改日志](CHANGELOG.md)

ESM 示例使用本地构建产物，先执行 `npm run build`。包发布到 npm 后，可将导入路径改为 `lifecycle-kit`。

>[!CAUTION]
> 早期开发阶段请勿用于生产环境。

## 1. 设计结构

库按职责分为四层：

- hook：只承载业务逻辑，不参与调度。
- scheduler：处理 `sync`、`deferred`、`async` 三种执行模式。
- Scope：托管定时器、事件监听、请求和观察器，统一清理。
- 桥接层：把原生能力转成 hook，不接管浏览器自身的状态管理。

覆盖范围：

- 页面就绪、资源加载、页面可见性、离开确认、页面卸载。
- 元素挂载、更新、卸载与重挂载。
- Popover API、`<dialog>`、`command` 属性、View Transitions。
- `scheduler.postTask`、`requestIdleCallback`、`content-visibility`。
- `ResizeObserver`、`IntersectionObserver`、自定义元素升级、Trusted Types。
- SSR 环境，以及跨框架的 `mount / update / unmount` 契约。

## 2. 安装与构建

运行时没有第三方依赖，devDependencies 仅用于构建和测试。

```bash
npm install
npm run build
npm test
npm run typecheck
```

构建输出：

| 文件 | 格式 | 用途 |
|---|---|---|
| `dist/lifecycle-kit.esm.js` | ESM | 打包器与原生 ES 模块 |
| `dist/lifecycle-kit.cjs` | CommonJS | Node 或旧工具链 |
| `dist/lifecycle-kit.iife.js` | IIFE | 浏览器 `<script>`，压缩输出 |
| `auto.js` | IIFE | 浏览器 `<script>`，未压缩，仓库内已附带 |

前三个文件由 `src/index.js` 构建；`auto.js` 和 IIFE 产物由 `src/auto-entry.js` 构建。`package.json` 的 `exports` 指向 `dist/`，使用包入口前需要执行构建。修改 `src/` 后重新运行 `npm run build`，不要手工编辑 `auto.js`。

## 3. 快速开始

### 3.1 直接引入 auto.js

```html
<script src="auto.js"></script>
<script>
  LC.on('mount', ({ el }) => {
    console.log('mounted', el);
  });

  LC.on('popoverOpen', ({ el }) => {
    console.log('popover opened', el.id);
  });
</script>

<div data-lc-mount="initCard">...</div>
<div popover id="menu">...</div>
```

脚本会注册 `window.LC` 和 `window.LifecycleKit`，两者指向同一个实例，并立即执行 boot、声明式扫描和原生能力绑定。

### 3.2 引入构建产物

```html
<script src="dist/lifecycle-kit.iife.js"></script>
<script>
  LC.on('mount', ({ el }) => console.log('mounted', el));
</script>
```

行为与 `auto.js` 一致，区别仅在于输出经过压缩。

### 3.3 使用 ESM

```js
import { createLifecycle } from './dist/lifecycle-kit.esm.js';

const lc = createLifecycle({
  debug: false,
  autoBoot: true,
  hookTimeout: 3000,
  onError(err, payload) {
    console.error('[lifecycle]', payload.type, err);
  },
});

lc.on('mount', (ctx) => {
  console.log('mounted', ctx.el);
});
```

ESM/CJS 入口没有副作用：导入不会挂载 `window.LC`，也不会启动任何实例。新建的实例不携带预注册 hook 或监听，由 `autoBoot: true` 启动。仅导入 `createLifecycle` 而不调用它，不会创建后台实例。

需要全局单例时显式安装：

```js
import LC, { autoInstall, installGlobal } from './dist/lifecycle-kit.esm.js';

autoInstall();   // 挂载 window.LC / window.LifecycleKit，并 boot
// installGlobal(); // 只挂载，不 boot

LC.on('visibilityChange', ({ hidden }) => {
  console.log(hidden ? 'hidden' : 'visible');
});
```

ESM 入口导出 `createLifecycle`、`VERSION`、`installGlobal`、`autoInstall` 和默认单例。

### 3.4 交互演示页

仓库附带 [lifecycle-demo.html](lifecycle-demo.html)，直接用浏览器打开即可（依赖 `./auto.js`）。页面提供各生命周期 hook 的触发按钮，以及三种执行模式对比、`priority` + 父子深度排序、`once`、错误隔离、async 超时、`onCleanup` 逆序清理、事件桥接等演示，并实时显示调用顺序、耗时统计与元素状态时间线。

## 4. 配置项

`createLifecycle(options)` 支持以下选项：

| 选项 | 类型 | 默认值 | 说明 |
|---|---|---|---|
| `debug` | `boolean` | `false` | 输出调试日志，并以表格打印耗时统计 |
| `ssr` | `boolean` | 自动检测 | 缺少 `window` 或 `document` 时为 `true`，可显式覆盖 |
| `autoBoot` | `boolean` | `true` | 创建后自动绑定原生能力并扫描声明式属性 |
| `hookTimeout` | `number` | `3000` | 异步 hook 超时时间，单位毫秒 |
| `domEvents` | `boolean` | `true` | 是否派发 `lc:*` CustomEvent |
| `eventPrefix` | `string` | `'lc:'` | CustomEvent 名称前缀 |
| `trustedTypes` | `'auto' \| boolean \| 'strict' \| 'off'` | `'auto'` | Trusted Types policy 策略 |
| `trustedTypesPolicyName` | `string` | `'lifecycle-kit'` | policy 名称 |
| `trustedTypesPolicy` | `string` | `'lifecycle-kit'` | `trustedTypesPolicyName` 的别名，policy 名称 |
| `clearOnDispose` | `boolean` | `true` | 安全写入的内容是否在 scope 销毁时清除 |
| `maxErrors` | `number` | `100` | 每个实例错误上报队列的保留上限，超出丢弃最旧 |
| `onError` | `(err, payload) => void` | — | 错误回调 |
| `onMetric` | `(metric) => void` | — | 耗时统计回调 |
| `logger` | `((event: LogEvent) => void) \| { warn: (...args) => void }` | — | 日志回调，参数为 `{ level, message, ...meta }`，也接受带 `warn` 方法的对象 |

`onError` 的 payload 为 `{ type, hookId, element, meta, fatal, error }`。`onMetric` 的 payload 为 `{ type, hookId, cost, start, end, status }`，其中 `status` 取 `complete`、`error` 或 `timeout`。每个实例的错误队列相互隔离且有界，未配置 `onError` 时至少通过 `console.warn` 告警。

## 5. 核心概念

### 5.1 执行模式

| 模式 | 行为 |
|---|---|
| `sync` | 在当前调用栈执行。若返回 Promise，同步部分立即执行，待 Promise settle 后才收敛 `signal`、清理与桥接事件；返回值仅包含同步结果 |
| `deferred` | 同步部分立即执行，返回 Promise 的部分进入微任务 |
| `async` | 串行执行，返回 Promise |

内置类型映射：

| 模式 | hook 类型 |
|---|---|
| `sync` | `ready`、`visibilityChange`、`pageHide`、`pageRestore`、`beforeLeave`、`pageUnload`、`popoverOpen`、`popoverClose`、`dialogOpen`、`dialogClose`、`dialogCancel`、`dialogBackdropClick`、`topLayerChange`、`command`、`attributeChanged`、`propChanged`、`focusIn`、`focusOut`、`autoFocused`、`inertApplied`、`inertRemoved`、`mediaChanged`、`resized`、`intersected`、`contentRender`、`contentUnrender`、`patchApplied`、`idle`、`idleTimeout` |
| `deferred` | `create`、`mount`、`remount`、`unmount`、`update`、`upgraded`、`transitionUpdate`、`afterTransition` |
| `async` | `resourcesLoaded`、`resourceLoaded`、`moduleLoaded`、`beforeTransition`、`taskUserBlocking`、`taskUserVisible`、`taskBackground` |

`beforeTransition` 是 async kind。`lc.viewTransition()` 会等待它完成后再执行 `updateFn`，因此可以在其中进行异步准备。

`attributeChanged`、`topLayerChange`、`idleTimeout` 等类型由应用通过 `lc.run` 主动触发。

### 5.2 注册与触发

`lc.on(type, fn)` 注册全局 hook：该类型每次运行都会触发。例如 `lc.on('mount', fn)` 会在每个通过 `lc.element()` 绑定的元素挂载时触发，`ctx.el` 指向当前元素。只监听单个元素时使用元素绑定：

```js
const off = lc.on('mount', (ctx) => {
  console.log('mounted', ctx.el); // 所有元素
});

lc.element(el, {
  mount: (ctx) => console.log('mounted', el), // 仅该元素
});

off();

lc.once('mount', () => {
  console.log('only once');
});

lc.register({
  ready: [initLayout, initData],
  mount: initCard,
});

lc.run('mount', { el: card });
lc.runSync('ready', {});
```

| 方法 | 说明 |
|---|---|
| `on(type, fn, options?)` | 注册 hook，返回卸载函数 |
| `once(type, fn, options?)` | 注册只执行一次的 hook |
| `register(hooksMap, options?)` | 批量注册 |
| `run(type, context)` | 按该类型的执行模式触发 |
| `runSync(type, context)` | 强制同步触发 |
| `simulate(type, context)` | 触发 hook，但不派发 `lc:*` 事件 |

### 5.3 排序

执行顺序：

1. `priority` 升序，默认 `100`。
2. 父子深度：`mount` 类父级优先，`unmount` 类子级优先。
3. 注册顺序。

父子关系由 `ownerId` 和 `parentId` 建立，与 DOM 结构无关：

```js
lc.on('mount', parentHook, { ownerId: 'card', priority: 100 });
lc.on('mount', childHook, { parentId: 'card', priority: 100 });
```

相同 `ownerId` 的多个 hook 都会被保留，深度按其中最大的计算。深度计算采用显式栈的迭代 DFS（三色标记），长链不会造成递归栈溢出，遇到环会自动跳过。`once` 标记保存在实例级 `WeakMap` 中，不写入元素属性，也不跨实例串号；注册序号在 `reset()` 后保持递增。

自定义 hook 类型：

```js
lc.defineHook('cardReady', { kind: 'deferred', timeout: 2000 });
```

### 5.4 统一模型的边界

统一的是 hook 的注册、排序、执行模式、超时、错误隔离、指标和清理机制，不统一各原生能力自身的状态语义。

由调度器管理：

- 注册、卸载、优先级、父子顺序和 `once`。
- `sync` / `deferred` / `async` 的执行时机与微任务边界。
- `hookTimeout`、`ctx.signal`、`ctx.onCleanup`。
- 错误隔离、`onError`、`onMetric`、`logger`。
- 元素状态机与 Scope 清理。
- 自动 boot、声明式扫描和动态节点绑定。

仅做事件转发，状态由浏览器或平台管理：

- Popover、`<dialog>`、`command`、页面可见性、卸载、资源加载。
- Observer、`content-visibility`、局部更新、焦点、`inert`、媒体查询。
- View Transitions、`scheduler.postTask`、`requestIdleCallback`、模块加载、自定义元素升级。

转发类 hook 不接管对话框模态栈、popover 顶层状态、Observer 的持续回调、View Transitions 的快照生命周期或 postTask 的优先级调度。需要操作原生对象时使用 `ctx.raw`：

```js
lc.on('popoverOpen', ({ el, raw }) => {
  console.log(el, raw instanceof Event);
});

lc.on('resized', ({ entries, raw }) => {
  console.log(entries[0].contentRect, raw);
});
```

常见取值：

| hook | `ctx.raw` |
|---|---|
| `popoverOpen`、`popoverClose`、`command`、`beforeLeave`、`pageUnload`、`pageRestore` | 原生 Event |
| `dialogOpen`、`dialogClose`、`dialogCancel`、`dialogBackdropClick` | 原生 Event；由 `open` 属性观察触发时为 MutationRecord |
| `visibilityChange`、`focusIn`、`focusOut`、`resourceLoaded`、`resourcesLoaded`、`mediaChanged` | 原生 Event |
| `autoFocused` | 获得 autofocus 的元素 |
| `inertApplied`、`inertRemoved` | 触发布景 inert 的 top-layer 元素 |
| `resized`、`intersected` | ResizeObserver / IntersectionObserver 实例 |
| `contentRender`、`contentUnrender` | IntersectionObserverEntry 或 `contentvisibilityautostatechange` 事件 |
| `patchApplied` | MutationRecord |
| `idle` | IdleDeadline |
| `taskUserBlocking`、`taskUserVisible`、`taskBackground` | 调度参数 |
| `moduleLoaded` | 模块命名空间或加载 Event |
| `upgraded` | `customElements.whenDefined()` 返回的 Promise |
| `beforeTransition`、`transitionUpdate`、`afterTransition` | `updateFn`、更新结果或 ViewTransition 对象 |

通过 `lc.run(type, context)` 手动触发时，`ctx.raw` 由调用方传入。

## 6. 元素生命周期

```js
const scope = lc.element(document.querySelector('#card'), {
  mount(ctx) {
    ctx.el.classList.add('is-ready');
  },
  update(ctx) {
    console.log(ctx.prevProps, ctx.nextProps);
  },
  unmount(ctx) {
    console.log('element unmounted', ctx.el);
  },
});
```

传入单个函数等价于 `{ mount: fn }`：

```js
lc.element(card, initCard);
```

元素加入 DOM 时触发 `mount`，移除时触发 `unmount` 并销毁该元素的 Scope，再次加入时触发 `remount`。重复调用 `lc.element()` 会合并 hooks，不会覆盖先前的注册。

`ctx.state` 的状态：

| 状态 | 说明 |
|---|---|
| `idle` | 尚未挂载 |
| `sync_done` | 同步阶段完成 |
| `async_pending` | 等待异步 hook |
| `ready` | 挂载完成 |
| `error` | 异常 |
| `unmounted` | 已卸载 |

异步 hook 用 `ctx.state.cancelled` 判断元素是否已卸载：

```js
lc.element(card, {
  async mount(ctx) {
    const data = await fetchData();
    if (ctx.state.cancelled) return;
    render(ctx.el, data);
  },
});
```

`options` 支持 `once`、`priority`、`ownerId`、`parentId` 和 `context`。`context` 中的字段会附加到该元素的 hook 上下文。

| 方法 | 说明 |
|---|---|
| `lc.element(el, hooks, options?)` | 绑定元素生命周期，返回元素 Scope |
| `lc.scopeOf(el)` | 读取元素 Scope，未绑定时返回 `null` |

## 7. Scope

Scope 托管副作用，销毁时统一清理：

```js
const scope = lc.scope();

scope.setTimeout(() => console.log('timeout'), 1000);
scope.addEventListener(window, 'resize', onResize);
scope.fetch('/api/user');
scope.onCleanup(() => console.log('cleanup'));

scope.dispose();
```

`lc.scope()` 返回根 scope，`lc.scope(parentScope)` 或 `parentScope.createChild()` 创建子 scope。

| 成员 | 说明 |
|---|---|
| `signal` | AbortSignal |
| `disposed` | 是否已销毁 |
| `parent` | 父 scope，根 scope 为 `null` |
| `onCleanup(fn)` | 注册清理函数，返回取消注册函数 |
| `setTimeout(fn, ms)` | 托管定时器 |
| `setInterval(fn, ms)` | 托管循环定时器 |
| `addEventListener(target, type, fn, options?)` | 通过 AbortSignal 托管监听 |
| `fetch(url, options?)` | 托管请求 |
| `requestIdleCallback(fn, options?)` | 托管空闲回调 |
| `postTask(fn, priority)` | 托管任务调度，回退实现尊重 `signal` 并以 `AbortError` 拒绝取消的任务 |
| `createChild()` | 创建子 scope |
| `detach()` | 从父 scope 注销，之后不再随父 scope 一起销毁 |
| `removeChild(child)` | 从当前 scope 移除指定子 scope |
| `dispose()` | 销毁当前 scope，返回清理过程中收集的错误数组 `unknown[]`；空数组表示全部成功 |

清理顺序为子 scope、AbortSignal、逆序 cleanup。单个 cleanup 抛错不影响后续 cleanup：错误会被收集、通过 `onError` 上报，并在 `dispose()` 返回值中按序返回。`postTask` 的回退实现统一使用宏任务语义（`background` 优先空闲回调），避免微任务与原生 task 级调度顺序不一致。

Scope 销毁后再调用 `onCleanup(fn)`，fn 会立即执行；此后的 `setTimeout`、`addEventListener` 等注册不会触发回调。在已销毁的 scope 上注册副作用无效，应先创建新的子 scope。

## 8. 属性代理

`lc.props(el)` 返回的属性代理适用于 `checked`、`value`、`disabled` 等非字符串属性：

```js
const props = lc.props(input);

props.checked = true;    // 同时写入 input.checked
props.disabled = false;  // 同时写入 input.disabled
```

赋值同步写回元素同名属性，并在同一 tick 内合并为一次 `propChanged`：

```js
lc.on('propChanged', ({ el, prop, oldValue, newValue }) => {
  console.log(prop, oldValue, newValue);
});
```

## 9. 跨框架契约

`lc.mount`、`lc.update`、`lc.unmount` 定义最小挂载契约，不包含框架运行时集成。框架生命周期到这三个方法的映射由适配器完成。

```js
await lc.mount(el, { id: 1 });
await lc.update(el, { id: 1 }, { id: 2 });
await lc.unmount(el);
```

对应 hook：

```js
lc.on('mount', ({ el, props }) => {});
lc.on('update', ({ el, prevProps, nextProps }) => {});
lc.on('unmount', ({ el }) => {});
```

适配器示例：[React](examples/react-adapter.js)、[Vue](examples/vue-adapter.js)、[Svelte](examples/svelte-adapter.js)。示例由 `npm test` 中的冒烟测试覆盖；仓库不含 CI 工作流，上传代码不会触发 GitHub Actions，构建与测试在本地执行。

## 10. 声明式绑定

`data-lc-*` 属性把全局函数绑定到元素生命周期：

| 属性 | 对应 hook | 值 |
|---|---|---|
| `data-lc-ready` | `ready` | 全局函数名 |
| `data-lc-mount` | `mount` | 全局函数名 |
| `data-lc-unmount` | `unmount` | 全局函数名 |
| `data-lc-popover` | `popoverOpen` + `popoverClose` | 对象名 |
| `data-lc-dialog` | `dialogOpen` + `dialogClose` + `dialogCancel` | 对象名 |
| `data-lc-command` | `command` | 全局函数名 |
| `data-lc-lazy` | `resourceLoaded` | 全局函数名 |
| `data-lc-visibility` | `visibilityChange` | 全局函数名 |
| `data-lc-before-leave` | `beforeLeave` | 全局函数名 |
| `data-lc-once` | — | `"true"` 时所有 hook 只执行一次 |
| `data-lc-priority` | — | 数字，默认 `100` |

函数名支持点路径：

```js
window.user = {
  initCard(ctx) {
    console.log('card mounted', ctx.el);
  },
  menu: {
    open(ctx) {},
    close(ctx) {},
  },
  dialog: {
    open(ctx) {},
    close(ctx) {},
    cancel(ctx) {},
  },
};
```

```html
<div data-lc-mount="user.initCard" data-lc-priority="50"></div>
<div popover id="menu" data-lc-popover="user.menu"></div>
<dialog data-lc-dialog="user.dialog">
  <button>关闭</button>
</dialog>
```

`lc.namespace(name, hooks)` 批量注册全局命名空间（名称须为合法标识符，且不得覆盖已存在的全局属性）：

```js
lc.namespace('user', { initCard, openMenu, closeMenu });
```

点路径解析仅读取目标对象的自有属性，拒绝 `constructor`、`__proto__` 等原型链成员，避免原型污染。动态插入的声明式元素由 MutationObserver 扫描并绑定，绑定发生在浏览器执行观察器回调之后。

## 11. 原生能力

以下能力默认由 `autoBoot` 绑定。

### 11.1 Popover

监听 `toggle` 事件，触发 `popoverOpen` 或 `popoverClose`。打开时给 body 的其他直接子元素设置 `inert`，关闭时移除。

```js
lc.on('popoverOpen', ({ el }) => console.log('opened', el.id));
lc.on('popoverClose', ({ el }) => console.log('closed', el.id));
```

### 11.2 Dialog

- `dialogOpen`：`showModal()`、`show()` 或 `open` 属性打开。
- `dialogClose`：关闭。
- `dialogCancel`：按 ESC 触发。hook 返回 `true` 时由库调用 `preventDefault()`。
- `dialogBackdropClick`：点击背景区域。判定依据为点击坐标是否落在 dialog 边框之外，点击 dialog 自身空白区不触发，上下文携带 `isBackdrop: true`。

```js
lc.on('dialogCancel', () => hasUnsavedChanges());

lc.on('dialogBackdropClick', ({ el, isBackdrop }) => {
  if (isBackdrop) el.close();
});
```

也可以自行调用 `event.preventDefault()` 阻止关闭。两种方式选其一，不要同时使用。

### 11.3 command 属性

```html
<button command="show-modal" commandfor="confirm-dialog">打开</button>
<dialog id="confirm-dialog">...</dialog>
```

```js
lc.on('command', ({ el, command, target, event }) => {
  console.log(command, target);
});
```

选择器限定为 `button[command]`，`ctx.target` 由 `commandfor` 解析。

### 11.4 页面可见性与卸载

- `visibilitychange` → `visibilityChange`、`pageHide`、`pageRestore`
- `beforeunload` → `beforeLeave`
- `pagehide` → `pageUnload`
- `pageshow` 且 `persisted` 为 `true` → `pageRestore`

`beforeLeave` 返回非空字符串会触发浏览器的离开确认：

```js
lc.on('beforeLeave', () => {
  if (hasUnsavedChanges()) return '确定离开吗？';
});

lc.on('visibilityChange', ({ hidden }) => {
  console.log(hidden ? 'hidden' : 'visible');
});
```

`pagehide` 不销毁根 scope。页面进入 bfcache 后监听保持有效，恢复时 `pageRestore` 正常触发，原生能力桥接继续工作。

### 11.5 资源加载

- 元素的 `load` → `resourceLoaded`
- `window` 的 `load` → `resourcesLoaded`
- `loading="lazy"` 的图片和 iframe 也触发 `resourceLoaded`

```js
lc.on('resourceLoaded', ({ el, type, url }) => {
  console.log(type, url);
});
```

### 11.6 View Transitions

```js
await lc.viewTransition(async () => {
  updatePageContent();
});
```

依次触发 `beforeTransition`、传入的 `updateFn`、`transitionUpdate`、`afterTransition`。浏览器不支持时按相同顺序执行，不做过渡。

### 11.7 观察器

```js
import { observeResize, observeIntersection } from './src/native/observers.js';

observeResize(el, lc);

observeIntersection(el, lc, {
  rootMargin: '100px',
  threshold: 0.1,
});
```

对应 hook 为 `resized` 和 `intersected`。观察器注册到元素所在 scope，元素卸载或 scope 销毁时自动断开。这两个函数不从包根入口导出，需要按源码路径引入。

### 11.8 其他集成

| 能力 | hook / API |
|---|---|
| 焦点变化 | `focusIn`、`focusOut`、`autoFocused` |
| 背景 inert | `inertApplied`、`inertRemoved` |
| picture 媒体查询 | `mediaChanged`，支持动态插入的 `<source>` |
| 局部更新 | `patchApplied` |
| content-visibility | `contentRender`、`contentUnrender`。优先使用原生 `contentvisibilityautostatechange`，CSS 文件中的规则也能触发；旧浏览器回退到 IntersectionObserver，需要内联 style 或 `.content-vis` 类名 |
| 自定义元素升级 | `upgraded` |
| 模块加载 | `moduleLoaded` |
| 任务调度 | `taskUserBlocking`、`taskUserVisible`、`taskBackground` |
| 空闲回调 | `idle` |

## 12. 安全写入

```js
const scope = lc.scope();

lc.safeHTML(scope, container, '<p>content</p>');
lc.safeSetAttribute(scope, container, 'aria-describedby', 'desc');
```

`safeHTML` 始终先用 DOMParser + 标签/属性白名单净化 HTML，再经 Trusted Types policy 转换：非白名单标签会被解包并保留安全子节点，危险协议 URL（如 `javascript:`、`data:text/html`）会被置空或拒绝，不使用正则解析 HTML。无 `DOMParser` 的纯 SSR 环境退化为纯文本转义，绝不返回可执行标记。policy 按实例缓存在 `WeakMap` 中，不污染全局。

默认的 `trustedTypes: 'auto'` 不强制启用 Trusted Types：没有 `window.trustedTypes` 时仍执行白名单净化，未配置 Trusted Types CSP 的页面使用默认配置不会报错，但建议配合 CSP 以获得浏览器级防护。

| 配置 | 行为 |
|---|---|
| `trustedTypes: 'auto'` | 默认值，仅当 `window.trustedTypes` 存在时创建 policy；否则仍执行白名单净化 |
| `trustedTypes: true` | 尝试创建 policy，不可用时退回白名单净化并记录告警 |
| `trustedTypes: 'strict'` | 必须创建 policy，不可用时抛错 |
| `trustedTypes: false` / `'off'` | 不创建 policy，仅执行白名单净化 |
| `trustedTypesPolicyName` / `trustedTypesPolicy` | policy 名称，默认 `lifecycle-kit` |

scope 销毁时，`safeHTML` 写入的内容被清空，`safeSetAttribute` 设置的属性被移除。写入根 scope 且不希望被清除时关闭该行为：

```js
lc.safeHTML(scope, el, '<p>content</p>', { clearOnDispose: false });
lc.safeSetAttribute(scope, el, 'aria-describedby', 'desc', { clearOnDispose: false });
```

建议在元素 scope 中写入，卸载时自动清理。

## 13. SSR 与 Worker

SSR 检测条件为 `typeof window === 'undefined' || typeof document === 'undefined'`，可用 `ssr` 显式覆盖：

```js
const lc = createLifecycle({ ssr: true });

lc.on('ready', () => {
  console.log('ready immediately in SSR');
});
```

SSR 行为：`ready` 注册后立即执行；其他 DOM hook 注册为 no-op 并警告；`lc.element` 返回可用 scope 但不操作 DOM；`boot` 跳过。

Worker 环境缺少 `window` / `document`，检测结果为 `ssr: true`，DOM hook 禁用并输出警告。设置 `ssr: false` 可覆盖检测结果，但 DOM 能力仍取决于实际环境。

## 14. 事件桥接

`domEvents` 为 `true` 时，hook 调用同时派发 CustomEvent，名称为 `eventPrefix` 加 hook 类型：

```js
document.addEventListener('lc:popoverOpen', (event) => {
  console.log(event.detail.el);
});

const app = createLifecycle({ eventPrefix: 'app:' });
document.addEventListener('app:popoverOpen', (event) => {
  console.log(event.detail.el);
});
```

`domEvents: false` 时完全不派发。自定义 hook 类型遵循相同命名规则。`lc.simulate(type, context)` 只执行 hook，不派发事件。

## 15. 错误处理与耗时统计

```js
const lc = createLifecycle({
  onError(err, payload) {
    reportError(err, payload);
  },
  onMetric(metric) {
    console.log(metric.type, metric.cost, metric.status);
  },
  logger(event) {
    console.log(event.level, event.message);
  },
  debug: true,
});
```

执行规则：

- 单个 hook 抛错不中断同类型后续 hook，错误按实例排队上报（`onError`），队列上限由 `maxErrors` 控制，超出时丢弃最旧。
- `fatal: true` 的 hook 抛错不中断调度遍历，但会在 `payload.fatal` 与 `onError` 中标记严重级别，调用方可据此升级处理。
- async hook 超过 `hookTimeout` 按错误处理，指标中记为 `status: 'timeout'`。
- sync hook 可返回 Promise：同步部分立即执行，待 Promise settle 后才收敛 `signal`、清理与桥接事件；拒绝时上报错误并反映在指标中。
- 单个 cleanup 抛错不影响后续 cleanup。

每个 hook 上下文注入 `ctx.signal`，结束时自动 abort：

| 结束方式 | `signal.reason` |
|---|---|
| 正常 | `complete` |
| 抛错 | `error` |
| 超时 | `timeout`，同时触发 `onError` |

`ctx.onCleanup(fn)` 注册的清理函数按逆序执行，返回的函数可用于取消注册。常见资源的清理方式：

| 资源 | 清理方式 |
|---|---|
| `scheduler.postTask` | 传入 `ctx.signal`，或用 `ctx.onCleanup` 取消 |
| `requestIdleCallback` | `ctx.onCleanup(() => cancelIdleCallback(id))` |
| `setTimeout` / `setInterval` | `clearTimeout` / `clearInterval` |
| Observer | `ctx.onCleanup(() => observer.disconnect())` |
| `<dialog>` 模态 | 模态栈不可通过信号取消，cleanup 中判断 `dialog.open` 后调用 `dialog.close()` |
| `fetch` | 使用 `ctx.signal` 或 Scope 托管的 fetch |
| `addEventListener` | 使用 `ctx.signal` 或 `ctx.onCleanup` 移除监听 |
| `requestAnimationFrame` | `ctx.onCleanup(() => cancelAnimationFrame(id))` |
| View Transitions | 已开始的过渡不可取消，cleanup 后忽略过期结果 |

```js
lc.on('mount', async (ctx) => {
  const observer = new ResizeObserver(() => console.log('resized'));
  observer.observe(ctx.el);
  ctx.onCleanup(() => observer.disconnect());

  const idleId = requestIdleCallback(() => console.log('idle work'));
  ctx.onCleanup(() => cancelIdleCallback(idleId));

  const dialog = ctx.el.querySelector('dialog');
  if (dialog) {
    dialog.showModal();
    ctx.onCleanup(() => {
      if (dialog.open) dialog.close();
    });
  }

  await waitForReadyState();
});
```

长期存在的资源应注册在 Scope 上，而不是 hook 上下文。

## 16. 启动与重置

```js
lc.boot();
lc.boot(document.querySelector('#app'));
```

`boot` 幂等，重复调用不会重复绑定。

`lc.reset()` 默认保留已注册的 hook，仅重建运行时状态：销毁根 scope 与元素 scope、清理元素状态、清空错误上报队列、清空自定义 hook 类型与 `once` 标记实例表、清空声明式绑定缓存；`autoBoot` 开启时重新 boot。需要同时清空 hook 时使用 `lc.reset({ clearHooks: true })`。

`reset()` 是重建实例语义：会触发元素 scope 的 unmount 清理，但不触发 `pageUnload`，该 hook 只由浏览器的 `pagehide` 事件产生。

## 17. 完整示例

```html
<div id="card" data-lc-mount="demo.initCard">
  <button command="show-modal" commandfor="confirm">删除</button>
</div>

<dialog id="confirm">
  <p>确认删除？</p>
  <button command="close" commandfor="confirm">取消</button>
</dialog>

<div popover id="menu">菜单内容</div>
```

```js
import { createLifecycle } from './dist/lifecycle-kit.esm.js';

const lc = createLifecycle({
  onError(err, payload) {
    console.error(payload.type, err);
  },
});

lc.namespace('demo', {
  initCard({ el }) {
    el.classList.add('is-ready');
  },
});

lc.on('dialogOpen', ({ el }) => {
  console.log('dialog opened', el.id);
});

lc.on('dialogCancel', () => false);

lc.on('popoverOpen', ({ el }) => {
  console.log('popover opened', el.id);
});

lc.on('visibilityChange', ({ hidden }) => {
  document.body.classList.toggle('is-hidden', hidden);
});
```

## 18. 浏览器兼容性

库在能力缺失时不抛错，对应的 hook 不触发。

| 能力 | 最低版本（Chrome / Firefox / Safari） | 缺失时行为 |
|---|---|---|
| AbortController / AbortSignal | 66 / 57 / 11.1 | 核心依赖，需要 polyfill |
| MutationObserver | 18 / 14 / 6.1 | 仅静态扫描，动态节点不绑定 |
| Popover API | 114 / 125 / 17 | popover hook 不触发 |
| `<dialog>` | 37 / 98 / 15.4 | dialog hook 不触发 |
| `command` 属性 | 135 / 128 / 19 | `command` hook 不触发 |
| View Transitions | 111 / — / 18 | 按顺序执行更新逻辑，无过渡 |
| `scheduler.postTask` | 55 / — / 16.4 | 降级到宏任务（`background` 优先空闲回调），尊重 `signal`，取消时以 `AbortError` 拒绝 |
| `requestIdleCallback` | 47 / 55 / 16.4 | 降级到 setTimeout |
| content-visibility | 85 / 125 / 18 | 原生事件优先（Chrome 115+）；旧版回退 IntersectionObserver，需内联 style 或 `.content-vis` |
| Trusted Types | 83 / — / 17 | `auto` 仍执行白名单净化，需配合 CSP；`strict` 抛错 |
| ResizeObserver | 64 / 69 / 13.1 | `resized` 不触发 |
| IntersectionObserver | 51 / 55 / 12.1 | `intersected` 不触发 |
| `matchMedia` | 9 / 6 / 5.1 | `mediaChanged` 不触发 |
| `customElements.whenDefined` | 54 / 63 / 10.1 | `upgraded` 不触发 |
| `fetch` | 42 / 39 / 10.1 | Scope.fetch 不可用 |

## 19. 目录结构

```text
.
├── package.json
├── package-lock.json
├── LICENSE
├── CHANGELOG.md
├── CONTRIBUTING.md
├── SECURITY.md
├── rollup.config.js
├── tsconfig.types.json
├── auto.js                      # 构建产物
├── lifecycle-demo.html          # 平面线条简约风格调度演示页
├── README.md
├── README.en.md
├── types/
│   ├── index.d.ts
│   └── contract.ts              # 类型契约测试
├── .gitignore
├── .npmignore
├── .github/
│   ├── ISSUE_TEMPLATE/
│   │   ├── bug_report.md
│   │   └── feature_request.md
│   └── PULL_REQUEST_TEMPLATE.md
├── examples/
│   ├── react-adapter.js
│   ├── vue-adapter.js
│   └── svelte-adapter.js
├── src/
│   ├── index.js                 # ESM/CJS 入口
│   ├── auto-entry.js            # IIFE / auto.js 入口
│   ├── lifecycle.js
│   ├── api/                     # global / declarative / events / boot
│   ├── core/                    # scheduler / hook-registry / hook-kind /
│   │                            # order / once / errors / metrics / symbols /
│   │                            # logger / internals
│   ├── scope/                   # scope / timers / listeners / requests
│   ├── runtime/                 # element-state / async-hook / ssr / contract
│   ├── dom/                     # ready / resources / visibility / unload /
│   │                            # element / upgrade
│   └── native/                  # 原生能力桥接模块（含 trusted-types / posttask）
├── dist/                        # 构建产物：esm / cjs / iife
└── test/
    ├── core.test.js
    ├── examples.test.js
    ├── scope.test.js
    ├── native.test.js
    ├── hardening.test.js
    ├── hardening2.test.js
    ├── contract.test.js
    └── architecture.test.js
```

仓库不含 CI 工作流，上传代码不会触发 GitHub Actions。变更记录见 [CHANGELOG.md](CHANGELOG.md)。
