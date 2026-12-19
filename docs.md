# vinaweb-life-cycle-kit 使用指南

## 1. 概述

`vinaweb-life-cycle-kit` 是一个零运行时依赖的浏览器生命周期调度库，npm 包名为 `lifecycle-kit`。它以统一的 `hook` 模型承接页面生命周期、元素生命周期和浏览器原生能力，并提供可控的调度顺序、错误隔离、耗时统计与副作用清理机制。

> 本文档中的 ESM 示例默认使用本地构建产物，执行 `npm run build` 后即可运行。如果该包已发布到 npm，可将导入路径替换为 `lifecycle-kit`。

核心设计原则：

- **hook 只做业务**：hook 负责具体业务逻辑，不承担调度职责。
- **scheduler 管调度**：统一处理 `sync`、`deferred`、`async` 三种执行模式。
- **scope 管清理**：定时器、事件监听、请求和观察器均由 `Scope` 托管。
- **adapter 管平台**：原生能力通过事件桥接转换，不接管浏览器自身的状态管理。

主要能力：

- 页面就绪、资源加载、页面可见性、离开确认与卸载处理。
- 元素挂载、更新、卸载和重挂载。
- Popover API、`<dialog>`、`command` 属性、View Transitions。
- `scheduler.postTask`、`requestIdleCallback`、`content-visibility`。
- `ResizeObserver`、`IntersectionObserver`、自定义元素升级。
- Trusted Types 安全写入。
- SSR 环境支持。
- 跨框架 `mount / update / unmount` 契约。

完整实现契约见 [README.md](README.md)。

## 2. 安装与构建

项目运行时没有第三方依赖，所有依赖仅用于构建和测试。

| 项目 | 值 |
|---|---|
| 仓库名 | `vinaweb-life-cycle-kit` |
| npm 包名 | `lifecycle-kit` |
| 发布状态 | 以 npm 实际发布为准；本地示例使用构建产物 |

```bash
npm install
npm run build
npm test
npm run dev
```

构建生成三个产物：

| 文件 | 格式 | 说明 |
|---|---|---|
| `dist/lifecycle-kit.esm.js` | ESM | 现代打包器与原生模块使用 |
| `dist/lifecycle-kit.cjs` | CommonJS | Node 或旧工具链使用 |
| `dist/lifecycle-kit.iife.js` | IIFE | 浏览器 `<script>` 直接引入，压缩输出 |

`package.json` 中的 `exports` 指向 `dist` 目录，因此使用包入口前需要先执行构建。

`auto.js` 也是 Rollup 构建产物（入口为 `src/auto-entry.js`），与 `dist/` 中的文件同源。仓库已包含构建好的 `auto.js`，可直接引入；修改 `src/` 后需运行 `npm run build` 重新生成，请勿手工编辑。

## 3. 快速开始

### 3.1 使用 auto.js（无需构建）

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

`auto.js` 是经典脚本，包含完整实现并自动完成初始化，不依赖 npm 构建产物。引入后会注册 `window.LC` 与 `window.LifecycleKit`，并自动启动声明式绑定和原生能力。

### 3.2 使用浏览器构建产物

```html
<script src="dist/lifecycle-kit.iife.js"></script>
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

IIFE 入口会在浏览器中注册 `window.LC` 和 `window.LifecycleKit`，两者指向同一个生命周期实例。

### 3.3 ESM 使用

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

**ESM/CJS 入口没有副作用**：导入不会挂载 `window.LC`，也不会自动 `boot()`。
上面示例中的 `lc` 是一张白纸，由 `autoBoot: true` 显式启动。如果只导入
`createLifecycle` 而从不调用它，不会有任何后台实例运行。

需要全局单例时显式安装：

```js
import LC, { autoInstall } from './dist/lifecycle-kit.esm.js';

autoInstall();            // 挂载 window.LC / window.LifecycleKit 并 boot
// 或者只挂载不 boot：installGlobal()
LC.on('visibilityChange', ({ hidden }) => {
  console.log(hidden ? 'hidden' : 'visible');
});
```

IIFE 构建（`dist/lifecycle-kit.iife.js` 与 `auto.js`）使用 `src/auto-entry.js`，
会自动完成安装与 boot。两者指向同一个单例。

## 4. 配置项

`createLifecycle(options)` 支持以下配置：

| 选项 | 类型 | 默认值 | 说明 |
|---|---|---|---|
| `debug` | `boolean` | `false` | 输出调试日志，并以表格形式打印耗时统计 |
| `ssr` | `boolean` | 自动检测 | 无 `window` 或无 `document` 时自动为 `true`，可显式覆盖 |
| `autoBoot` | `boolean` | `true` | 创建后自动绑定原生能力并启动声明式绑定 |
| `hookTimeout` | `number` | `3000` | 异步 hook 的统一超时时间，单位毫秒 |
| `domEvents` | `boolean` | `true` | 是否派发 `lc:*` CustomEvent；为 `false` 时完全不派发 |
| `eventPrefix` | `string` | `'lc:'` | CustomEvent 名称前缀 |
| `trustedTypes` | `'auto' \| true \| false` | `'auto'` | Trusted Types policy 启用策略 |
| `trustedTypesPolicyName` | `string` | `'lifecycle-kit'` | Trusted Types policy 名称 |
| `onError` | `(err, payload) => void` | — | 错误回调 |
| `onMetric` | `(metric) => void` | — | hook 耗时统计回调 |
| `logger` | `(event) => void` | — | 自定义日志函数 |

`onError` 的 `payload` 包含 `type`、`hookId`、`element`、`meta`、`fatal` 和 `error`。

`onMetric` 接收 `{ type, hookId, cost, start, end }`。

## 5. 核心概念

### 5.1 Hook 执行模式

每个 hook 类型都有一个执行模式：

| 模式 | 行为 |
|---|---|
| `sync` | 在当前调用栈同步执行；如果注册的是 `async` 函数，会产生警告并被跳过 |
| `deferred` | 同步部分立即执行；返回 Promise 的部分进入微任务，不阻塞事件回调栈 |
| `async` | 串行执行，并返回 Promise |

内置 hook 的类型映射如下：

| 模式 | hook 类型 |
|---|---|
| `sync` | `ready`、`visibilityChange`、`pageHide`、`pageRestore`、`beforeLeave`、`pageUnload`、`popoverOpen`、`popoverClose`、`dialogOpen`、`dialogClose`、`dialogCancel`、`dialogBackdropClick`、`topLayerChange`、`command`、`attributeChanged`、`propChanged`、`focusIn`、`focusOut`、`autoFocused`、`inertApplied`、`inertRemoved`、`mediaChanged`、`resized`、`intersected`、`contentRender`、`contentUnrender`、`patchApplied`、`idle`、`idleTimeout` |
| `deferred` | `create`、`mount`、`remount`、`unmount`、`update`、`upgraded`、`transitionUpdate`、`afterTransition` |
| `async` | `resourcesLoaded`、`resourceLoaded`、`moduleLoaded`、`beforeTransition`、`taskUserBlocking`、`taskUserVisible`、`taskBackground` |

`beforeTransition` 是 `async` kind：`lc.viewTransition()` 会等待它全部完成后才执行 `updateFn`，因此可以在其中安全地做异步准备工作。

部分类型（例如 `attributeChanged`、`topLayerChange`、`idleTimeout`）需要由应用通过 `lc.run` 主动触发。

### 5.2 注册与触发

`lc.on(type, fn)` 注册的是**全局 hook**：只要该类型的 hook 被运行，它就会触发。
例如 `lc.on('mount', fn)` 会在**每一个**通过 `lc.element()` 绑定的元素挂载时触发，
`ctx.el` 指向当前元素。若只想监听某个元素的 mount，应使用元素绑定：

```js
const off = lc.on('mount', (ctx) => {
  console.log('mounted', ctx.el); // 所有元素
});

// 只监听单个元素
lc.element(el, { mount: (ctx) => console.log('mounted', el) });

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

API：

| 方法 | 说明 |
|---|---|
| `on(type, fn, options?)` | 注册 hook，返回卸载函数 |
| `once(type, fn, options?)` | 注册只执行一次的 hook |
| `register(hooksMap, options?)` | 批量注册 hooks |
| `run(type, context)` | 按 hook 类型对应的执行模式触发 |
| `runSync(type, context)` | 强制同步触发 |
| `simulate(type, context)` | 模拟触发，不派发 `lc:*` 事件 |

### 5.3 排序规则

hook 按以下顺序执行：

1. `priority` 升序，默认值为 `100`。
2. 父子深度，`mount` 类 hook 父级优先，`unmount` 类 hook 子级优先。
3. 注册顺序。

父子关系通过 `ownerId` 和 `parentId` 建立，不依赖 DOM 结构：

```js
lc.on('mount', parentHook, { ownerId: 'card', priority: 100 });
lc.on('mount', childHook, { parentId: 'card', priority: 100 });
```

`once` 标记保存在 `WeakMap` 中，不会写入元素属性。

如需自定义 hook 类型：

```js
lc.defineHook('cardReady', { kind: 'deferred', timeout: 2000 });
```

### 5.4 统一模型边界与 ctx.raw

统一模型统一的是 hook 的**注册、排序、执行模式、超时、错误隔离、指标和 scope 清理**，不统一各原生能力自身的状态语义。

真正受调度器管理的内容：

- hook 注册、卸载、优先级、父子顺序和 `once`。
- `sync` / `deferred` / `async` 的执行时机与微任务边界。
- `hookTimeout`、`ctx.signal` 与 `ctx.onCleanup`。
- 错误隔离、`onError`、`onMetric`、`logger`。
- 元素状态机与 `Scope` 生命周期清理。
- 自动 `boot`、声明式扫描以及动态节点绑定。

以下能力只做事件转发，状态由浏览器或平台管理：

- Popover、`<dialog>`、`command` 属性、页面可见性、卸载、资源加载。
- Observer、`content-visibility`、局部更新、焦点、`inert`、媒体查询。
- View Transitions、`scheduler.postTask`、`requestIdleCallback`、模块加载、自定义元素升级。

这些转发类 hook 不会接管对话框模态栈、popover 顶层状态、IntersectionObserver 持续回调、View Transitions 快照生命周期或 postTask 优先级调度。需要直接调用原生 API 时，使用 `ctx.raw`：

```js
lc.on('popoverOpen', ({ el, raw }) => {
  console.log(el, raw instanceof Event);
});

lc.on('resized', ({ entries, raw }) => {
  console.log(entries[0].contentRect, raw);
});
```

`ctx.raw` 的常见取值：

| hook | `ctx.raw` |
|---|---|
| `popoverOpen`、`popoverClose`、`command`、`beforeLeave`、`pageUnload`、`pageRestore` | 原生 Event |
| `dialogOpen`、`dialogClose`、`dialogCancel`、`dialogBackdropClick` | 原生 Event；由 `open` 属性观察触发时为 MutationRecord |
| `visibilityChange`、`focusIn`、`focusOut`、`resourceLoaded`、`resourcesLoaded`、`mediaChanged` | 原生 Event |
| `autoFocused` | 获得 autofocus 的元素 |
| `inertApplied`、`inertRemoved` | 触发布局背景 inert 的 top-layer 元素 |
| `resized`、`intersected` | ResizeObserver / IntersectionObserver 实例 |
| `contentRender`、`contentUnrender` | IntersectionObserverEntry |
| `patchApplied` | MutationRecord |
| `idle` | IdleDeadline |
| `taskUserBlocking`、`taskUserVisible`、`taskBackground` | 调度参数 |
| `moduleLoaded` | 模块命名空间或加载 Event |
| `upgraded` | `customElements.whenDefined()` 返回的 Promise |
| `beforeTransition`、`transitionUpdate`、`afterTransition` | `updateFn`、更新结果或 ViewTransition 对象 |

手动通过 `lc.run(type, context)` 触发时，`ctx.raw` 由调用方自行传入。

## 6. 元素生命周期

`lc.element(el, hooks, options?)` 用于绑定单个元素的生命周期：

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

也可以传入单个函数，等价于 `{ mount: fn }`：

```js
lc.element(card, initCard);
```

元素被加入 DOM 时触发 `mount`；被移除时触发 `unmount` 并销毁该元素的 `Scope`；再次加入时触发 `remount`。

元素状态保存在 `ctx.state` 中：

| 状态 | 说明 |
|---|---|
| `idle` | 尚未挂载 |
| `sync_done` | 同步阶段完成 |
| `async_pending` | 等待异步 hook 完成 |
| `ready` | 挂载完成 |
| `error` | 异常状态 |
| `unmounted` | 已卸载 |

异步 hook 可以通过 `ctx.state.cancelled` 判断元素是否已经卸载：

```js
lc.element(card, {
  async mount(ctx) {
    const data = await fetchData();
    if (ctx.state.cancelled) return;
    render(ctx.el, data);
  },
});
```

`lc.element` 支持的常用选项包括 `once`、`priority`、`ownerId`、`parentId`，以及向元素 hook 传递附加上下文数据的 `context`。

相关方法：

| 方法 | 说明 |
|---|---|
| `lc.element(el, hooks, options?)` | 绑定元素生命周期，返回该元素的 `Scope` |
| `lc.scopeOf(el)` | 读取元素当前的 `Scope`，未绑定时返回 `null` |

## 7. Scope 使用

`Scope` 负责托管所有副作用，销毁时会自动清理：

```js
const scope = lc.scope();

const timer = scope.setTimeout(() => {
  console.log('timeout');
}, 1000);

scope.addEventListener(window, 'resize', onResize);
scope.fetch('/api/user');

scope.onCleanup(() => {
  console.log('cleanup');
});

scope.dispose();
```

`lc.scope()` 返回实例的根 scope；传入父 scope 时会创建子 scope：

```js
const child = lc.scope(parentScope);
```

也可以使用 `parentScope.createChild()`。

Scope API：

| 成员 | 说明 |
|---|---|
| `signal` | `AbortSignal` |
| `disposed` | 是否已销毁 |
| `onCleanup(fn)` | 注册清理函数，返回取消注册函数 |
| `setTimeout(fn, ms)` | 托管定时器 |
| `setInterval(fn, ms)` | 托管循环定时器 |
| `addEventListener(target, type, fn, options?)` | 通过 `AbortSignal` 托管事件监听 |
| `fetch(url, options?)` | 托管 fetch 请求 |
| `requestIdleCallback(fn, options?)` | 托管空闲回调 |
| `postTask(fn, priority)` | 托管任务调度 |
| `createChild()` | 创建子 scope |
| `dispose()` | 销毁当前 scope |

`dispose()` 的清理顺序为：子 scope、`AbortSignal`、逆序 cleanup。单个 cleanup 抛错不会影响后续 cleanup。

`dispose()` 之后调用 `scope.onCleanup(fn)` 会**立即执行** `fn`（而不会保留到将来），
此后的 `setTimeout` / `addEventListener` 等托管 API 注册的回调也不会再触发。
在已销毁 scope 上注册副作用属于无效操作，应先创建新的子 scope。

## 8. 非字符串属性代理

`lc.props(el)` 返回一个属性代理，适用于 `checked`、`value`、`disabled` 等非字符串属性：

```js
const props = lc.props(input);

props.checked = true;    // 同时写入 input.checked
props.disabled = false;  // 同时写入 input.disabled
```

代理赋值会**同步写回元素的同名属性**，因此上面的代码会立即反映到 DOM；
随后在同一 tick 内合并为一次 `propChanged` 通知：

```js
lc.on('propChanged', ({ el, prop, oldValue, newValue }) => {
  console.log(prop, oldValue, newValue);
});
```

## 9. 跨框架契约

`lc.mount`、`lc.update`、`lc.unmount` 提供最小跨框架挂载契约。这里的“契约”仅指以下三个函数签名，不包含任何框架运行时集成；框架生命周期到这些方法的映射由适配器负责。

```js
await lc.mount(el, { id: 1 });
await lc.update(el, { id: 1 }, { id: 2 });
await lc.unmount(el);
```

对应 hook：

```js
lc.on('mount', ({ el, props }) => {
  // 挂载
});

lc.on('update', ({ el, prevProps, nextProps }) => {
  // 更新
});

lc.on('unmount', ({ el }) => {
  // 卸载
});
```

适配器示例：

- [React 适配器](examples/react-adapter.js)
- [Vue 适配器](examples/vue-adapter.js)
- [Svelte 适配器](examples/svelte-adapter.js)

示例通过 `npm test` 中的 examples 冒烟测试验证，CI 会连同构建和测试一起执行。

## 10. 声明式绑定

`data-lc-*` 属性可以把全局函数绑定到元素生命周期。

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

`lc.namespace(name, hooks)` 可以批量注册全局命名空间：

```js
lc.namespace('user', {
  initCard,
  openMenu,
  closeMenu,
});
```

动态插入的声明式元素会自动扫描并绑定。

## 11. 原生能力

以下能力大多由 `autoBoot` 自动绑定；需要按元素启用的能力会单独说明。

### 11.1 Popover

- 监听 `toggle` 事件。
- `popoverOpen`：popover 打开。
- `popoverClose`：popover 关闭。
- 打开时对背景的 body 直接子元素施加 `inert`，关闭时移除。

```js
lc.on('popoverOpen', ({ el }) => {
  console.log('opened', el.id);
});

lc.on('popoverClose', ({ el }) => {
  console.log('closed', el.id);
});
```

### 11.2 Dialog

- `dialogOpen`：通过 `showModal()`、`show()` 或 `open` 属性打开。
- `dialogClose`：dialog 关闭。
- `dialogCancel`：按 ESC 触发；hook 返回 `true` 时由库统一调用 `preventDefault()`。
- `dialogBackdropClick`：点击 dialog **背景区域**。判定基于点击坐标是否落在 dialog 边框之外，点击 dialog 自身的空白区域不会触发；上下文中带有 `isBackdrop: true`。

```js
lc.on('dialogCancel', () => {
  // 推荐只 return true，库会统一 preventDefault，无需手动调用
  return hasUnsavedChanges();
});

lc.on('dialogBackdropClick', ({ el, isBackdrop }) => {
  if (isBackdrop) el.close();
});
```

> 也可以直接使用 `event.preventDefault()` 自行阻止；两种方式不要混用，选其一即可。

### 11.3 command 属性

监听带有 `command` 属性的按钮点击：

```html
<button command="show-modal" commandfor="confirm-dialog">打开</button>

<dialog id="confirm-dialog">...</dialog>
```

```js
lc.on('command', ({ el, command, target, event }) => {
  console.log(command, target);
});
```

### 11.4 页面可见性与卸载

- `visibilitychange` → `visibilityChange`、`pageHide`、`pageRestore`
- `beforeunload` → `beforeLeave`
- `pagehide` → `pageUnload`，并同步销毁根 scope
- `pageshow` 恢复 → `pageRestore`

`beforeLeave` 返回非空字符串时，会触发浏览器的离开确认：

```js
lc.on('beforeLeave', () => {
  if (hasUnsavedChanges()) return '确定离开吗？';
});
```

```js
lc.on('visibilityChange', ({ hidden }) => {
  console.log(hidden ? 'hidden' : 'visible');
});
```

### 11.5 资源加载

- 元素的 `load` 事件 → `resourceLoaded`
- `window` 的 `load` 事件 → `resourcesLoaded`
- `loading="lazy"` 的图片和 iframe 通过懒加载事件触发 `resourceLoaded`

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

依次触发：

1. `beforeTransition`
2. 用户传入的 `updateFn`
3. `transitionUpdate`
4. `afterTransition`

浏览器不支持 View Transitions 时，直接按相同顺序执行更新逻辑。

### 11.7 观察器

```js
// 源码级按需使用
import { observeResize, observeIntersection } from './src/native/observers.js';

observeResize(el, lc);

observeIntersection(el, lc, {
  rootMargin: '100px',
  threshold: 0.1,
});
```

对应 hook：

- `resized`
- `intersected`

观察器会注册到元素所在 scope，元素卸载或 scope 销毁时自动断开。

`observeResize` 与 `observeIntersection` 不通过包根入口导出，适合在源码级按需引入。

### 11.8 其他原生集成

| 能力 | 对应 hook / API |
|---|---|
| 焦点变化 | `focusIn`、`focusOut`、`autoFocused` |
| `inert` 背景 | `inertApplied`、`inertRemoved` |
| `picture` 媒体查询 | `mediaChanged` |
| `data-patch` 局部更新 | `patchApplied` |
| `content-visibility` | `contentRender`、`contentUnrender`（优先使用原生 `contentvisibilityautostatechange`，CSS 文件设置也可触发；旧浏览器回退到 IntersectionObserver，需内联 style 或 `.content-vis` 类名） |
| 自定义元素升级 | `upgraded` |
| 模块加载 | `moduleLoaded` |
| 任务调度 | `taskUserBlocking`、`taskUserVisible`、`taskBackground` |
| 空闲回调 | `idle` |

## 12. 安全写入

库不直接暴露 `innerHTML` 写入入口，统一使用：

```js
const scope = lc.scope();

lc.safeHTML(scope, container, '<p>content</p>');
lc.safeSetAttribute(scope, container, 'aria-describedby', 'desc');
```

默认配置为 `trustedTypes: 'auto'`。该模式不会强制启用 Trusted Types：普通页面中不会创建 policy，`safeHTML` 直接以字符串写入；仅当检测到 `window.trustedTypes` 时才按需创建 policy。因此，未配置 Trusted Types CSP 的宿主页面使用默认配置不会因为本库主动创建策略而报错。

Trusted Types 写入通过配置控制：

| 配置 | 行为 |
|---|---|
| `trustedTypes: 'auto'` | 默认值；仅当 `window.trustedTypes` 存在时创建 policy |
| `trustedTypes: true` | 主动尝试创建 policy；不可用时退回普通字符串写入 |
| `trustedTypes: 'strict'` | 必须创建 policy；不可用时**抛错**，适合高安全要求场景 |
| `trustedTypes: false` | 不创建 policy，`safeHTML` 直接写入字符串 |
| `trustedTypesPolicyName` | policy 名称，默认 `lifecycle-kit` |

```js
const lc = createLifecycle({
  trustedTypes: 'auto',
  trustedTypesPolicyName: 'my-app-policy',
});
```

未配置 Trusted Types CSP 的页面不应强制启用 `trustedTypes: true`。需要完全关闭时使用 `trustedTypes: false`。

scope 销毁时，`safeHTML` 写入的内容会被清空，`safeSetAttribute` 设置的属性会被移除。
若写入目标是根 scope（`lc.scope()`）且不希望被清空，可按需关闭：

```js
lc.safeHTML(scope, el, '<p>content</p>', { clearOnDispose: false });
lc.safeSetAttribute(scope, el, 'aria-describedby', 'desc', { clearOnDispose: false });
```

建议在元素 scope（`lc.element(el, hooks)` 返回的 scope）中写入，卸载时自动清理。

## 13. SSR

SSR 自动检测规则为 `typeof window === 'undefined' || typeof document === 'undefined'`。也可以通过 `ssr` 显式覆盖自动检测结果：

```js
const lc = createLifecycle({ ssr: true });

lc.on('ready', () => {
  console.log('ready immediately in SSR');
});
```

SSR 行为：

- `ready` 注册后立即执行。
- 其他 DOM 相关 hook 注册为 no-op，并产生警告。
- `lc.element` 返回可用的子 scope，但不执行 DOM 操作。
- `boot` 自动跳过。

Web Worker 中缺少 `window` / `document`，自动检测结果为 `ssr: true`，DOM 类 hook 默认禁用并输出 Worker 警告；显式设置 `ssr: false` 可覆盖自动检测结果，此时 hook 会照常注册，但实际 DOM 能力仍取决于运行环境。

## 14. 事件桥接

当 `domEvents` 为 `true` 时，hook 调用会同时派发 CustomEvent。事件名为 `eventPrefix + hook 类型`，默认前缀为 `lc:`：

```js
document.addEventListener('lc:popoverOpen', (event) => {
  console.log(event.detail.el);
});

document.addEventListener('lc:dialogClose', (event) => {
  console.log(event.detail.returnValue);
});
```

```js
const lc = createLifecycle({
  eventPrefix: 'app:',
});

document.addEventListener('app:popoverOpen', (event) => {
  console.log(event.detail.el);
});
```

`domEvents: false` 时完全不派发这些事件。

默认前缀下的全部内置事件名：

- 同步事件：`lc:ready`、`lc:visibilityChange`、`lc:pageHide`、`lc:pageRestore`、`lc:beforeLeave`、`lc:pageUnload`、`lc:popoverOpen`、`lc:popoverClose`、`lc:dialogOpen`、`lc:dialogClose`、`lc:dialogCancel`、`lc:dialogBackdropClick`、`lc:topLayerChange`、`lc:command`、`lc:attributeChanged`、`lc:propChanged`、`lc:focusIn`、`lc:focusOut`、`lc:autoFocused`、`lc:inertApplied`、`lc:inertRemoved`、`lc:mediaChanged`、`lc:resized`、`lc:intersected`、`lc:contentRender`、`lc:contentUnrender`、`lc:patchApplied`、`lc:idle`、`lc:idleTimeout`。
- deferred 事件：`lc:create`、`lc:mount`、`lc:remount`、`lc:unmount`、`lc:update`、`lc:upgraded`、`lc:transitionUpdate`、`lc:afterTransition`。
- async 事件：`lc:resourcesLoaded`、`lc:resourceLoaded`、`lc:moduleLoaded`、`lc:beforeTransition`、`lc:taskUserBlocking`、`lc:taskUserVisible`、`lc:taskBackground`。

自定义 hook 类型遵循同一规则：`${eventPrefix}${type}`。

`lc.simulate(type, context)` 会执行 hook，但不会派发这些事件。

## 15. 错误处理与耗时统计

```js
const lc = createLifecycle({
  onError(err, payload) {
    reportError(err, payload);
  },
  onMetric(metric) {
    console.log(metric.type, metric.cost, metric.status);
    // status: 'complete' | 'error' | 'timeout'
  },
  logger(event) {
    console.log(event.level, event.message);
  },
  debug: true,
});
```

hook 执行规则：

- 单个 hook 抛错不会中断同类型后续 hook。
- hook 注册时设置 `fatal: true`，错误会继续向上抛出。
- 异步 hook 超过 `hookTimeout` 时按错误处理，metrics 中以 `status: 'timeout'` 区分。
- `sync` kind 的 hook 不应返回 Promise：库会警告并忽略其结果（错误会被捕获上报）。
- 注册序号 `seq` 在 `reset()` 后保持单调递增，不会因 `clear()` 重置。
- 同一个 cleanup 抛出错误不会影响后续 cleanup。

每个 hook 的上下文都会注入 `ctx.signal`（AbortSignal）。hook 执行结束时 signal 会自动 abort：

- 正常结束：`signal.reason === 'complete'`。
- 执行抛出异常：`signal.reason === 'error'`。
- 超过 `hookTimeout`：`signal.reason === 'timeout'`，同时触发 `onError`。

每个 hook 上下文还提供 `ctx.onCleanup(fn)`。调度器会在 hook 正常结束、异常或超时后先 abort `ctx.signal`，再按注册顺序的逆序调用 cleanup；单个 cleanup 抛错不会影响其他 cleanup。cleanup 返回的函数可用于取消注册。

不同原生能力的清理方式：

| 能力 | 清理方式 |
|---|---|
| `scheduler.postTask` | 将 `ctx.signal` 传给 `postTask`，或用 `ctx.onCleanup` 触发额外取消逻辑 |
| `requestIdleCallback` | `ctx.onCleanup(() => cancelIdleCallback(id))` |
| `setTimeout` / `setInterval` | `clearTimeout` / `clearInterval` |
| `ResizeObserver` / `IntersectionObserver` | `ctx.onCleanup(() => observer.disconnect())` |
| `<dialog>` 的 `showModal()` | 模态栈无法通过信号取消；在 cleanup 中检查 `dialog.open` 后调用 `dialog.close()` |
| `fetch` | 直接使用 `ctx.signal`，或使用 `Scope` 托管的 fetch |
| `addEventListener` | 使用 `ctx.signal` 作为监听信号，或通过 `ctx.onCleanup` 移除监听 |
| `requestAnimationFrame` | `ctx.onCleanup(() => cancelAnimationFrame(id))` |
| View Transitions | 无法取消已开始的过渡；在 cleanup 后忽略过期的更新结果 |

示例：

```js
lc.on('mount', async (ctx) => {
  const observer = new ResizeObserver(() => {
    console.log('resized');
  });
  observer.observe(ctx.el);
  ctx.onCleanup(() => observer.disconnect());

  const idleId = requestIdleCallback(() => {
    console.log('idle work');
  });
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

`ctx.signal` 用于支持取消信号的 API，`ctx.onCleanup` 用于必须显式释放的资源。长期存在的资源应注册在 `Scope` 上。

## 16. 生命周期管理与重置

```js
lc.boot();
lc.boot(document.querySelector('#app'));
```

`boot` 是幂等的，重复调用不会重复绑定原生事件。

`lc.reset()` 会：

- 销毁当前 scope 与元素 scope；
- 清理元素状态；
- 清空已注册 hook 与错误上报队列；
- 清空声明式绑定缓存；
- 在 `autoBoot` 启用时重新 boot。

`reset()` 属于"重建实例"语义：它会触发元素 scope 的 unmount 清理，但**不会**
触发 `pageUnload`（该 hook 只由浏览器 `pagehide` 事件产生）。`pagehide` 本身
不会销毁根 scope，因此 bfcache 恢复后原生桥接仍然有效。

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

lc.on('dialogCancel', () => {
  return false;
});

lc.on('popoverOpen', ({ el }) => {
  console.log('popover opened', el.id);
});

lc.on('visibilityChange', ({ hidden }) => {
  document.body.classList.toggle('is-hidden', hidden);
});
```

## 18. 注意事项

- `auto.js` 与 `dist/lifecycle-kit.iife.js` 都由 Rollup 从 `src/auto-entry.js` 构建生成，会自动设置 `window.LC` 与 `window.LifecycleKit` 并 boot；请勿手工编辑。
- ESM/CJS 入口（`src/index.js`）导入时无副作用，不自动 boot；需要全局单例请显式调用 `installGlobal()` / `autoInstall()`。
- `autoBoot` 为 `true` 时会自动启动，需要手动控制启动过程时可设为 `false`。
- `beforeTransition` 是 async kind，库会等待其完成后再执行更新函数。
- `ctx.signal` 会在 hook 结束、异常或超时时 abort，临时资源应监听该信号清理。
- `ctx.onCleanup` 会在 hook 结束、异常或超时后按逆序执行，适合必须显式释放的资源。
- `ctx.raw` 提供原始事件、Observer entry、IdleDeadline、ViewTransition 等平台对象。
- `eventPrefix` 可调整 CustomEvent 名称，默认前缀为 `lc:`；`domEvents: false` 会关闭全部事件派发。
- `trustedTypes` 默认使用 `'auto'`，仅在运行环境存在 Trusted Types 时创建 policy。
- Worker 环境会输出警告；默认按无 DOM 环境处理，可通过 `ssr: false` 显式覆盖。
- 事件监听、定时器、请求和观察器应挂在 `Scope` 上，以便卸载时统一清理。
- View Transitions、`requestIdleCallback`、`scheduler.postTask` 等能力不可用时会使用降级方案。
- `ResizeObserver`、`IntersectionObserver` 在运行环境不支持时不会抛错，但对应用户 hook 不会触发。
- 动态插入的声明式元素需要等待浏览器执行 MutationObserver 回调后才会完成绑定。
- `lc.reset()` 会清除已注册 hook，适合测试或需要完全重建实例的场景。

## 18.1 浏览器兼容性矩阵

下表列出主要原生能力的最低版本与降级路径。库在能力缺失时不抛错，相关 hook 不触发。

| 能力 | 最低版本（Chrome / Firefox / Safari） | 不支持时的行为 |
|---|---|---|
| `AbortController` / `AbortSignal` | 66 / 57 / 11.1 | 核心依赖，需 polyfill |
| `MutationObserver` | 18 / 14 / 6.1 | 仅静态扫描，动态节点不绑定 |
| Popover API | 114 / 125 / 17 | `popoverOpen` / `popoverClose` 不触发 |
| `<dialog>` | 37 / 98 / 15.4 | dialog 相关 hook 不触发 |
| `command` 属性 | 135 / 128 / 19 | `command` hook 不触发 |
| View Transitions | 111 / / 18 | 顺序执行 before / update / after hook |
| `scheduler.postTask` | 55 / / 16.4 | `queueMicrotask` / `setTimeout` 降级 |
| `requestIdleCallback` | 47 / 55 / 16.4 | `setTimeout` 降级 |
| `content-visibility` | 85 / 125 / 18 | `contentvisibilityautostatechange`（Chrome 115+）优先；旧版回退 IntersectionObserver，需内联 style 或 `.content-vis` |
| Trusted Types | 83 / / 17 | `trustedTypes: 'auto'` 直接写字符串；`'strict'` 抛错 |
| `ResizeObserver` | 64 / 69 / 13.1 | `resized` 不触发 |
| `IntersectionObserver` | 51 / 55 / 12.1 | `intersected` / content-vis 回退不触发 |
| `matchMedia` | 9 / 6 / 5.1 | `mediaChanged` 不触发 |
| `customElements.whenDefined` | 54 / 63 / 10.1 | `upgraded` 不触发 |
| `fetch` | 42 / 39 / 10.1 | `Scope.fetch` 不可用 |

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
├── auto.js                      # 构建产物
├── README.md
├── docs.md
├── types/
│   └── index.d.ts
├── .gitignore
├── .npmignore
├── .github/
│   ├── workflows/ci.yml
│   ├── ISSUE_TEMPLATE/
│   │   ├── bug_report.md
│   │   └── feature_request.md
│   └── PULL_REQUEST_TEMPLATE.md
├── examples/
│   ├── react-adapter.js
│   ├── vue-adapter.js
│   └── svelte-adapter.js
├── src/
│   ├── index.js                 # 纯 ESM/CJS 入口
│   ├── auto-entry.js            # IIFE / auto.js 入口
│   ├── lifecycle.js
│   ├── api/                     # global / declarative / events / boot
│   ├── core/                    # scheduler / hook-registry / hook-kind /
│   │                            # order / once / errors / metrics / symbols / logger
│   ├── scope/                   # scope / timers / listeners / requests
│   ├── runtime/                 # element-state / async-hook / ssr / contract
│   ├── dom/                     # ready / resources / visibility / unload /
│   │                            # element / upgrade
│   └── native/                  # 17 个原生能力桥接模块（含 3 个 re-export）
├── dist/                        # 构建产物（esm / cjs / iife）
└── test/
    ├── core.test.js
    ├── examples.test.js
    ├── scope.test.js
    └── native.test.js
```

与 README §3 的差异仅在于展开层级：README 列出每个 `src/` 文件，本节按目录归类。

更完整的接口定义与实现约束请参考 [README.md](README.md)。
