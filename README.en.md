# VinaWeb Lifecycle Kit

 This is a zero-runtime-dependency browser lifecycle scheduler. A single hook model covers page lifecycle, element lifecycle, and native capability bridges, with defined scheduling order, error isolation, metrics, and effect cleanup.

[中文](README.md) · [CHANGELOG](CHANGELOG.md)

ESM examples use local build output. Run `npm run build` first. Once the package is published, replace import paths with `lifecycle-kit`.

>[!CAUTION]
> Do not use in production environments during the early development phase.

## 1. Structure

The library has four layers:

- hook: business logic only; no scheduling responsibility.
- scheduler: handles `sync`, `deferred`, and `async` execution modes.
- Scope: owns timers, listeners, requests, and observers, and cleans them up together.
- Bridge layer: translates native capabilities into hooks without taking over browser state.

Coverage:

- Page ready, resource loading, visibility, leave confirmation, and unload.
- Element mount, update, unmount, and remount.
- Popover API, `<dialog>`, `command` attribute, View Transitions.
- `scheduler.postTask`, `requestIdleCallback`, `content-visibility`.
- `ResizeObserver`, `IntersectionObserver`, custom element upgrades, Trusted Types.
- SSR environments and the cross-framework `mount / update / unmount` contract.

## 2. Install and build

There are no runtime dependencies. devDependencies are used only for building and testing.

```bash
npm install
npm run build
npm test
npm run typecheck
```

Build output:

| File | Format | Purpose |
|---|---|---|
| `dist/lifecycle-kit.esm.js` | ESM | Bundlers and native ES modules |
| `dist/lifecycle-kit.cjs` | CommonJS | Node and older toolchains |
| `dist/lifecycle-kit.iife.js` | IIFE | Browser `<script>`, minified |
| `auto.js` | IIFE | Browser `<script>`, unminified, committed to the repo |

The first three files are built from `src/index.js`; `auto.js` and the IIFE output are built from `src/auto-entry.js`. `exports` in `package.json` points to `dist/`, so build before using the package entry. After changing `src/`, rerun `npm run build`. Do not edit `auto.js` by hand.

## 3. Quick start

### 3.1 Load auto.js directly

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

The script registers `window.LC` and `window.LifecycleKit` as the same instance, then boots, scans declarative attributes, and binds native capabilities.

### 3.2 Load the build output

```html
<script src="dist/lifecycle-kit.iife.js"></script>
<script>
  LC.on('mount', ({ el }) => console.log('mounted', el));
</script>
```

Behavior matches `auto.js`; the only difference is minification.

### 3.3 Use ESM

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

The ESM/CJS entry has no side effects: importing it neither sets `window.LC` nor starts an instance. A new instance carries no pre-registered hooks or listeners and starts only through `autoBoot: true`. Importing `createLifecycle` without calling it creates no background instance.

To install a global singleton explicitly:

```js
import LC, { autoInstall, installGlobal } from './dist/lifecycle-kit.esm.js';

autoInstall();   // Set window.LC / window.LifecycleKit, then boot
// installGlobal(); // Set globals without booting

LC.on('visibilityChange', ({ hidden }) => {
  console.log(hidden ? 'hidden' : 'visible');
});
```

The ESM entry exports `createLifecycle`, `VERSION`, `installGlobal`, `autoInstall`, and the default singleton.

### 3.4 Interactive demo page

The repo includes [lifecycle-demo.html](lifecycle-demo.html), a flat line-art minimal-style page you can open directly in a browser (it loads `./auto.js`). It provides buttons to trigger each lifecycle hook, plus demos of the three execution modes, `priority` + parent-child depth ordering, `once`, error isolation, async timeouts, reverse `onCleanup` order, and the event bridge, with a live timeline of call order, metrics, and element state.

## 4. Options

`createLifecycle(options)` accepts:

| Option | Type | Default | Description |
|---|---|---|---|
| `debug` | `boolean` | `false` | Log debug messages and print metrics as a table |
| `ssr` | `boolean` | auto | `true` when `window` or `document` is missing; can be overridden |
| `autoBoot` | `boolean` | `true` | Bind native capabilities and scan declarative attributes on creation |
| `hookTimeout` | `number` | `3000` | Async hook timeout in milliseconds |
| `domEvents` | `boolean` | `true` | Dispatch `lc:*` CustomEvents |
| `eventPrefix` | `string` | `'lc:'` | CustomEvent name prefix |
| `trustedTypes` | `'auto' \| boolean \| 'strict' \| 'off'` | `'auto'` | Trusted Types policy strategy |
| `trustedTypesPolicyName` | `string` | `'lifecycle-kit'` | Policy name |
| `trustedTypesPolicy` | `string` | `'lifecycle-kit'` | Alias of `trustedTypesPolicyName` |
| `clearOnDispose` | `boolean` | `true` | Clear safe writes when the scope is disposed |
| `maxErrors` | `number` | `100` | Per-instance error queue limit; the oldest entry is dropped when exceeded |
| `onError` | `(err, payload) => void` | — | Error callback |
| `onMetric` | `(metric) => void` | — | Metrics callback |
| `logger` | `((event: LogEvent) => void) \| { warn: (...args) => void }` | — | Log callback receiving `{ level, message, ...meta }`, or an object exposing `warn` |

`onError` receives `{ type, hookId, element, meta, fatal, error }`. `onMetric` receives `{ type, hookId, cost, start, end, status }`, where `status` is `complete`, `error`, or `timeout`. Each instance has an isolated, bounded error queue; without `onError`, errors are at least reported via `console.warn`.

## 5. Core concepts

### 5.1 Execution modes

| Mode | Behavior |
|---|---|
| `sync` | Runs on the current call stack. If it returns a Promise, the synchronous part runs immediately while the signal, cleanup, and bridge events settle only after the Promise settles; the return value contains only synchronous results |
| `deferred` | Runs the synchronous part immediately; Promise results continue in a microtask |
| `async` | Runs serially and returns a Promise |

Built-in mapping:

| Mode | Hook types |
|---|---|
| `sync` | `ready`, `visibilityChange`, `pageHide`, `pageRestore`, `beforeLeave`, `pageUnload`, `popoverOpen`, `popoverClose`, `dialogOpen`, `dialogClose`, `dialogCancel`, `dialogBackdropClick`, `topLayerChange`, `command`, `attributeChanged`, `propChanged`, `focusIn`, `focusOut`, `autoFocused`, `inertApplied`, `inertRemoved`, `mediaChanged`, `resized`, `intersected`, `contentRender`, `contentUnrender`, `patchApplied`, `idle`, `idleTimeout` |
| `deferred` | `create`, `mount`, `remount`, `unmount`, `update`, `upgraded`, `transitionUpdate`, `afterTransition` |
| `async` | `resourcesLoaded`, `resourceLoaded`, `moduleLoaded`, `beforeTransition`, `taskUserBlocking`, `taskUserVisible`, `taskBackground` |

`beforeTransition` is an async kind. `lc.viewTransition()` waits for it before calling `updateFn`, so asynchronous preparation is safe there.

Types such as `attributeChanged`, `topLayerChange`, and `idleTimeout` are triggered by the application through `lc.run`.

### 5.2 Register and trigger

`lc.on(type, fn)` registers a global hook: it runs every time that hook type runs. `lc.on('mount', fn)` therefore runs for every element bound with `lc.element()`, with `ctx.el` pointing at the current element. To listen to one element only, use an element binding:

```js
const off = lc.on('mount', (ctx) => {
  console.log('mounted', ctx.el); // Every element
});

lc.element(el, {
  mount: (ctx) => console.log('mounted', el), // This element only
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

| Method | Description |
|---|---|
| `on(type, fn, options?)` | Register a hook; returns an unregister function |
| `once(type, fn, options?)` | Register a hook that runs once |
| `register(hooksMap, options?)` | Register several hooks at once |
| `run(type, context)` | Trigger using the type's execution mode |
| `runSync(type, context)` | Force synchronous execution |
| `simulate(type, context)` | Run hooks without dispatching `lc:*` events |

### 5.3 Ordering

Execution order:

1. `priority` ascending, default `100`.
2. Parent-child depth: parents first for `mount`-like types, children first for `unmount`-like types.
3. Registration order.

Parent-child relationships use `ownerId` and `parentId` and are independent of the DOM:

```js
lc.on('mount', parentHook, { ownerId: 'card', priority: 100 });
lc.on('mount', childHook, { parentId: 'card', priority: 100 });
```

Several hooks may share an `ownerId`; all are retained and the greatest depth is used. Depth computation uses an iterative DFS with an explicit stack (three-color marking), so long chains cannot overflow the call stack and cycles are skipped automatically. `once` markers live in a per-instance `WeakMap`, are never written to elements, and never leak across instances; registration sequence numbers keep increasing after `reset()`.

Custom hook types:

```js
lc.defineHook('cardReady', { kind: 'deferred', timeout: 2000 });
```

### 5.4 Scope of the unified model

What is unified is registration, ordering, execution mode, timeout, error isolation, metrics, and cleanup. Native state semantics are not unified.

Managed by the scheduler:

- Registration, removal, priority, parent-child order, and `once`.
- Timing and microtask boundaries of `sync`, `deferred`, and `async`.
- `hookTimeout`, `ctx.signal`, and `ctx.onCleanup`.
- Error isolation, `onError`, `onMetric`, and `logger`.
- The element state machine and Scope cleanup.
- Automatic boot, declarative scanning, and dynamic node binding.

Forwarded only, with state owned by the browser or platform:

- Popover, `<dialog>`, `command`, visibility, unload, resource loading.
- Observers, `content-visibility`, partial updates, focus, `inert`, media queries.
- View Transitions, `scheduler.postTask`, `requestIdleCallback`, module loading, custom element upgrades.

Forwarded hooks do not take over dialog modality, popover top-layer state, continuous Observer callbacks, View Transition snapshots, or postTask priority scheduling. Use `ctx.raw` to work with the native object:

```js
lc.on('popoverOpen', ({ el, raw }) => {
  console.log(el, raw instanceof Event);
});

lc.on('resized', ({ entries, raw }) => {
  console.log(entries[0].contentRect, raw);
});
```

Common `ctx.raw` values:

| Hook | `ctx.raw` |
|---|---|
| `popoverOpen`, `popoverClose`, `command`, `beforeLeave`, `pageUnload`, `pageRestore` | Native Event |
| `dialogOpen`, `dialogClose`, `dialogCancel`, `dialogBackdropClick` | Native Event, or MutationRecord when triggered by observing the `open` attribute |
| `visibilityChange`, `focusIn`, `focusOut`, `resourceLoaded`, `resourcesLoaded`, `mediaChanged` | Native Event |
| `autoFocused` | The element that received autofocus |
| `inertApplied`, `inertRemoved` | The top-layer element that triggered background inert |
| `resized`, `intersected` | ResizeObserver / IntersectionObserver instance |
| `contentRender`, `contentUnrender` | IntersectionObserverEntry or `contentvisibilityautostatechange` event |
| `patchApplied` | MutationRecord |
| `idle` | IdleDeadline |
| `taskUserBlocking`, `taskUserVisible`, `taskBackground` | Scheduler options |
| `moduleLoaded` | Module namespace or load Event |
| `upgraded` | Promise returned by `customElements.whenDefined()` |
| `beforeTransition`, `transitionUpdate`, `afterTransition` | `updateFn`, its result, or a ViewTransition object |

For manual `lc.run(type, context)` calls, the caller supplies `ctx.raw`.

## 6. Element lifecycle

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

Passing a single function is equivalent to `{ mount: fn }`:

```js
lc.element(card, initCard);
```

Adding an element to the DOM triggers `mount`; removing it triggers `unmount` and disposes the element's Scope; adding it again triggers `remount`. Repeated `lc.element()` calls merge hooks rather than replacing earlier ones.

`ctx.state` values:

| State | Meaning |
|---|---|
| `idle` | Not mounted |
| `sync_done` | Synchronous phase complete |
| `async_pending` | Waiting for async hooks |
| `ready` | Mount complete |
| `error` | Failed |
| `unmounted` | Unmounted |

Async hooks check `ctx.state.cancelled` to see whether the element was unmounted:

```js
lc.element(card, {
  async mount(ctx) {
    const data = await fetchData();
    if (ctx.state.cancelled) return;
    render(ctx.el, data);
  },
});
```

Options: `once`, `priority`, `ownerId`, `parentId`, and `context`. Fields in `context` are added to the element's hook context.

| Method | Description |
|---|---|
| `lc.element(el, hooks, options?)` | Bind element lifecycle; returns the element Scope |
| `lc.scopeOf(el)` | Return the element Scope, or `null` when unbound |

## 7. Scope

A Scope owns effects and cleans them up on disposal:

```js
const scope = lc.scope();

scope.setTimeout(() => console.log('timeout'), 1000);
scope.addEventListener(window, 'resize', onResize);
scope.fetch('/api/user');
scope.onCleanup(() => console.log('cleanup'));

scope.dispose();
```

`lc.scope()` returns the root scope. `lc.scope(parentScope)` or `parentScope.createChild()` creates a child scope.

| Member | Description |
|---|---|
| `signal` | AbortSignal |
| `disposed` | Whether the scope is disposed |
| `parent` | Parent scope, `null` for the root scope |
| `onCleanup(fn)` | Register a cleanup function; returns an unregister function |
| `setTimeout(fn, ms)` | Managed timer |
| `setInterval(fn, ms)` | Managed interval |
| `addEventListener(target, type, fn, options?)` | Managed listener using AbortSignal |
| `fetch(url, options?)` | Managed request |
| `requestIdleCallback(fn, options?)` | Managed idle callback |
| `postTask(fn, priority)` | Managed task; the fallback respects `signal` and rejects cancelled tasks with `AbortError` |
| `createChild()` | Create a child scope |
| `detach()` | Unregister from the parent scope so it is no longer disposed with the parent |
| `removeChild(child)` | Remove a child scope |
| `dispose()` | Dispose the scope and return an `unknown[]` of cleanup errors; an empty array means all succeeded |

Cleanup order is child scopes, AbortSignal, then cleanup functions in reverse. One failing cleanup does not affect the others: errors are collected, reported via `onError`, and returned in order by `dispose()`. The `postTask` fallback uses consistent macrotask semantics (idle callback first for `background`), avoiding ordering mismatches with native task-level scheduling.

After disposal, calling `onCleanup(fn)` runs `fn` immediately. Later `setTimeout` or `addEventListener` registrations never invoke their callbacks. Registering effects on a disposed scope has no effect; create a new child scope instead.

## 8. Property proxy

`lc.props(el)` returns a proxy for non-string properties such as `checked`, `value`, and `disabled`:

```js
const props = lc.props(input);

props.checked = true;    // Also sets input.checked
props.disabled = false;  // Also sets input.disabled
```

Assignment writes to the element property synchronously and produces one `propChanged` notification per tick:

```js
lc.on('propChanged', ({ el, prop, oldValue, newValue }) => {
  console.log(prop, oldValue, newValue);
});
```

## 9. Cross-framework contract

`lc.mount`, `lc.update`, and `lc.unmount` define a minimal mounting contract. They contain no framework runtime integration; mapping framework lifecycles to these methods is the adapter's job.

```js
await lc.mount(el, { id: 1 });
await lc.update(el, { id: 1 }, { id: 2 });
await lc.unmount(el);
```

Corresponding hooks:

```js
lc.on('mount', ({ el, props }) => {});
lc.on('update', ({ el, prevProps, nextProps }) => {});
lc.on('unmount', ({ el }) => {});
```

Adapter examples: [React](examples/react-adapter.js), [Vue](examples/vue-adapter.js), [Svelte](examples/svelte-adapter.js). Smoke tests in `npm test` cover them; the repo ships no CI workflow, so uploading code triggers no GitHub Actions, and builds/tests run locally.

## 10. Declarative bindings

`data-lc-*` attributes bind global functions to element lifecycle hooks:

| Attribute | Hook | Value |
|---|---|---|
| `data-lc-ready` | `ready` | Global function name |
| `data-lc-mount` | `mount` | Global function name |
| `data-lc-unmount` | `unmount` | Global function name |
| `data-lc-popover` | `popoverOpen` + `popoverClose` | Object name |
| `data-lc-dialog` | `dialogOpen` + `dialogClose` + `dialogCancel` | Object name |
| `data-lc-command` | `command` | Global function name |
| `data-lc-lazy` | `resourceLoaded` | Global function name |
| `data-lc-visibility` | `visibilityChange` | Global function name |
| `data-lc-before-leave` | `beforeLeave` | Global function name |
| `data-lc-once` | — | `"true"` runs every hook once |
| `data-lc-priority` | — | Number, default `100` |

Function names may use dotted paths:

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
  <button>Close</button>
</dialog>
```

`lc.namespace(name, hooks)` registers a global namespace in one call (the name must be a valid identifier and must not overwrite an existing global property):

```js
lc.namespace('user', { initCard, openMenu, closeMenu });
```

Dotted path resolution reads own properties only, rejecting prototype-chain members such as `constructor` and `__proto__` to prevent prototype pollution. A MutationObserver scans and binds declaratively marked nodes inserted later. Binding happens after the browser runs the observer callback.

## 11. Native capabilities

The following capabilities are bound by `autoBoot` by default.

### 11.1 Popover

Listens to `toggle` and fires `popoverOpen` or `popoverClose`. While open, other direct children of body receive `inert`; they are cleaned up on close.

```js
lc.on('popoverOpen', ({ el }) => console.log('opened', el.id));
lc.on('popoverClose', ({ el }) => console.log('closed', el.id));
```

### 11.2 Dialog

- `dialogOpen`: opened through `showModal()`, `show()`, or the `open` attribute.
- `dialogClose`: closed.
- `dialogCancel`: ESC pressed. Returning `true` from a hook makes the library call `preventDefault()`.
- `dialogBackdropClick`: a click on the backdrop. Detection checks whether the click coordinates fall outside the dialog's bounding box; clicks on the dialog's own padding do not fire. The context includes `isBackdrop: true`.

```js
lc.on('dialogCancel', () => hasUnsavedChanges());

lc.on('dialogBackdropClick', ({ el, isBackdrop }) => {
  if (isBackdrop) el.close();
});
```

Calling `event.preventDefault()` yourself also works. Use one approach, not both.

### 11.3 command attribute

```html
<button command="show-modal" commandfor="confirm-dialog">Open</button>
<dialog id="confirm-dialog">...</dialog>
```

```js
lc.on('command', ({ el, command, target, event }) => {
  console.log(command, target);
});
```

The selector is limited to `button[command]`, and `ctx.target` is resolved from `commandfor`.

### 11.4 Visibility and unload

- `visibilitychange` → `visibilityChange`, `pageHide`, `pageRestore`
- `beforeunload` → `beforeLeave`
- `pagehide` → `pageUnload`
- `pageshow` with `persisted: true` → `pageRestore`

Returning a non-empty string from `beforeLeave` triggers the browser's leave confirmation:

```js
lc.on('beforeLeave', () => {
  if (hasUnsavedChanges()) return 'Leave this page?';
});

lc.on('visibilityChange', ({ hidden }) => {
  console.log(hidden ? 'hidden' : 'visible');
});
```

`pagehide` does not dispose the root scope. Listeners remain alive in bfcache, `pageRestore` fires on return, and native bridges keep working.

### 11.5 Resource loading

- Element `load` → `resourceLoaded`
- Window `load` → `resourcesLoaded`
- Images and iframes with `loading="lazy"` also fire `resourceLoaded`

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

Hooks run in order: `beforeTransition`, the supplied `updateFn`, `transitionUpdate`, `afterTransition`. Without browser support, the same sequence runs without a transition.

### 11.7 Observers

```js
import { observeResize, observeIntersection } from './src/native/observers.js';

observeResize(el, lc);

observeIntersection(el, lc, {
  rootMargin: '100px',
  threshold: 0.1,
});
```

The hooks are `resized` and `intersected`. Observers register on the element's scope and disconnect on unmount or scope disposal. These functions are not exported from the package root and must be imported from the source path.

### 11.8 Other integrations

| Capability | Hook / API |
|---|---|
| Focus changes | `focusIn`, `focusOut`, `autoFocused` |
| Background inert | `inertApplied`, `inertRemoved` |
| picture media queries | `mediaChanged`, including dynamically inserted `<source>` |
| Partial updates | `patchApplied` |
| content-visibility | `contentRender`, `contentUnrender`. Prefers native `contentvisibilityautostatechange`, which also fires for rules from CSS files. Legacy fallback uses IntersectionObserver and requires an inline style or the `.content-vis` class |
| Custom element upgrades | `upgraded` |
| Module loading | `moduleLoaded` |
| Task scheduling | `taskUserBlocking`, `taskUserVisible`, `taskBackground` |
| Idle callbacks | `idle` |

## 12. Safe writes

```js
const scope = lc.scope();

lc.safeHTML(scope, container, '<p>content</p>');
lc.safeSetAttribute(scope, container, 'aria-describedby', 'desc');
```

`safeHTML` always sanitizes HTML through DOMParser with a tag/attribute allowlist before passing it through a Trusted Types policy: disallowed tags are unwrapped while keeping safe children, and dangerous URL schemes (such as `javascript:` and `data:text/html`) are stripped or rejected. HTML is never parsed with regular expressions. In a pure SSR environment without `DOMParser`, it falls back to plain-text escaping and never returns executable markup. Policies are cached per instance in a `WeakMap`, avoiding global pollution.

With the default `trustedTypes: 'auto'`, Trusted Types are not forced. Without `window.trustedTypes` the HTML is still sanitized; pages without a Trusted Types CSP therefore work with the default setting, though pairing it with a CSP is recommended for browser-level protection.

| Setting | Behavior |
|---|---|
| `trustedTypes: 'auto'` | Default; create a policy only when `window.trustedTypes` exists; still sanitizes otherwise |
| `trustedTypes: true` | Try to create a policy; otherwise fall back to sanitization with a warning |
| `trustedTypes: 'strict'` | Require a policy; throw when it cannot be created |
| `trustedTypes: false` / `'off'` | Never create a policy; sanitize only |
| `trustedTypesPolicyName` / `trustedTypesPolicy` | Policy name, default `lifecycle-kit` |

On scope disposal, safe HTML is cleared and safe attributes are removed. To keep them when writing to the root scope, disable that behavior:

```js
lc.safeHTML(scope, el, '<p>content</p>', { clearOnDispose: false });
lc.safeSetAttribute(scope, el, 'aria-describedby', 'desc', { clearOnDispose: false });
```

Writing in an element scope is preferred; cleanup then happens on unmount.

## 13. SSR and Workers

SSR is detected with `typeof window === 'undefined' || typeof document === 'undefined'` and can be overridden with `ssr`:

```js
const lc = createLifecycle({ ssr: true });

lc.on('ready', () => {
  console.log('ready immediately in SSR');
});
```

In SSR, `ready` runs immediately on registration; other DOM hooks register as no-ops with a warning; `lc.element` returns a usable scope but performs no DOM operations; `boot` is skipped.

Workers lack `window` and `document`, so detection yields `ssr: true`, DOM hooks are disabled, and a warning is logged. Setting `ssr: false` overrides detection, but DOM behavior still depends on the actual environment.

## 14. Event bridge

With `domEvents: true`, every hook call also dispatches a CustomEvent named `eventPrefix` plus the hook type:

```js
document.addEventListener('lc:popoverOpen', (event) => {
  console.log(event.detail.el);
});

const app = createLifecycle({ eventPrefix: 'app:' });
document.addEventListener('app:popoverOpen', (event) => {
  console.log(event.detail.el);
});
```

`domEvents: false` disables all dispatch. Custom hook types follow the same naming rule. `lc.simulate(type, context)` runs hooks without dispatching events.

## 15. Errors and metrics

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

Execution rules:

- One failing hook does not stop later hooks of the same type; errors are queued per instance and reported via `onError`, bounded by `maxErrors` (oldest dropped when exceeded).
- Errors from hooks marked `fatal: true` do not stop scheduler traversal, but are flagged as severe via `payload.fatal` and `onError` so callers can escalate.
- An async hook past `hookTimeout` is treated as an error and recorded as `status: 'timeout'`.
- A sync hook may return a Promise: the synchronous part runs immediately, and the signal, cleanup, and bridge events settle only after the Promise settles; rejection is reported and reflected in metrics.
- One failing cleanup does not stop later cleanups.

Each hook context receives `ctx.signal`, which is aborted when the hook ends:

| End state | `signal.reason` |
|---|---|
| Success | `complete` |
| Thrown error | `error` |
| Timeout | `timeout`, with `onError` called |

Cleanup functions registered with `ctx.onCleanup(fn)` run in reverse; the function they return cancels registration. Common cleanup patterns:

| Resource | Cleanup |
|---|---|
| `scheduler.postTask` | Pass `ctx.signal`, or cancel in `ctx.onCleanup` |
| `requestIdleCallback` | `ctx.onCleanup(() => cancelIdleCallback(id))` |
| `setTimeout` / `setInterval` | `clearTimeout` / `clearInterval` |
| Observers | `ctx.onCleanup(() => observer.disconnect())` |
| Dialog modality | The modal stack cannot be cancelled by a signal; check `dialog.open` in cleanup and call `dialog.close()` |
| `fetch` | Use `ctx.signal` or a Scope-managed request |
| `addEventListener` | Use `ctx.signal` or `ctx.onCleanup` |
| `requestAnimationFrame` | `ctx.onCleanup(() => cancelAnimationFrame(id))` |
| View Transitions | A started transition cannot be cancelled; ignore stale results after cleanup |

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

Long-lived resources belong on a Scope rather than in a hook context.

## 16. Boot and reset

```js
lc.boot();
lc.boot(document.querySelector('#app'));
```

`boot` is idempotent; repeated calls do not rebind native events.

`lc.reset()` keeps registered hooks by default and only rebuilds runtime state: it disposes the root and element scopes, clears element state, the error report queue, custom hook types and the per-instance `once` markers, and the declarative binding cache, then boots again when `autoBoot` is enabled. Pass `lc.reset({ clearHooks: true })` to also clear hooks.

`reset()` rebuilds the instance: it triggers element unmount cleanup but never fires `pageUnload`, which only comes from the browser's `pagehide` event.

## 17. Complete example

```html
<div id="card" data-lc-mount="demo.initCard">
  <button command="show-modal" commandfor="confirm">Delete</button>
</div>

<dialog id="confirm">
  <p>Delete this item?</p>
  <button command="close" commandfor="confirm">Cancel</button>
</dialog>

<div popover id="menu">Menu</div>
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

## 18. Browser compatibility

Missing capabilities do not throw; the related hooks simply do not fire.

| Capability | Minimum version (Chrome / Firefox / Safari) | When missing |
|---|---|---|
| AbortController / AbortSignal | 66 / 57 / 11.1 | Core dependency; needs a polyfill |
| MutationObserver | 18 / 14 / 6.1 | Static scan only; dynamic nodes are not bound |
| Popover API | 114 / 125 / 17 | Popover hooks do not fire |
| `<dialog>` | 37 / 98 / 15.4 | Dialog hooks do not fire |
| `command` attribute | 135 / 128 / 19 | `command` hook does not fire |
| View Transitions | 111 / — / 18 | Update sequence runs without a transition |
| `scheduler.postTask` | 55 / — / 16.4 | Falls back to macrotasks (idle callback first for `background`), respects `signal`, and rejects cancelled tasks with `AbortError` |
| `requestIdleCallback` | 47 / 55 / 16.4 | Falls back to setTimeout |
| content-visibility | 85 / 125 / 18 | Native event first (Chrome 115+); legacy fallback uses IntersectionObserver and needs an inline style or `.content-vis` |
| Trusted Types | 83 / — / 17 | `auto` still sanitizes and needs a CSP; `strict` throws |
| ResizeObserver | 64 / 69 / 13.1 | `resized` does not fire |
| IntersectionObserver | 51 / 55 / 12.1 | `intersected` does not fire |
| `matchMedia` | 9 / 6 / 5.1 | `mediaChanged` does not fire |
| `customElements.whenDefined` | 54 / 63 / 10.1 | `upgraded` does not fire |
| `fetch` | 42 / 39 / 10.1 | Scope.fetch unavailable |

## 19. Directory layout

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
├── auto.js                      # Build output
├── lifecycle-demo.html          # Flat line-art minimal-style scheduling demo
├── README.md
├── README.en.md
├── types/
│   ├── index.d.ts
│   └── contract.ts              # Type contract test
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
│   ├── index.js                 # ESM/CJS entry
│   ├── auto-entry.js            # IIFE / auto.js entry
│   ├── lifecycle.js
│   ├── api/                     # global / declarative / events / boot
│   ├── core/                    # scheduler / hook-registry / hook-kind /
│   │                            # order / once / errors / metrics / symbols /
│   │                            # logger / internals
│   ├── scope/                   # scope / timers / listeners / requests
│   ├── runtime/                 # element-state / async-hook / ssr / contract
│   ├── dom/                     # ready / resources / visibility / unload /
│   │                            # element / upgrade
│   └── native/                  # Native capability bridges (trusted-types / posttask)
├── dist/                        # Build output: esm / cjs / iife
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

The repo ships no CI workflow, so uploading code triggers no GitHub Actions.

Change history: [CHANGELOG.md](CHANGELOG.md).
