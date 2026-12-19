# VinaWeb Life Cycle Kit
A front-end page lifecycle scheduling library with zero runtime dependencies.  
The unified `hook` model covers page lifecycle, element lifecycle, and native browser capabilities, providing controllable scheduling order, error isolation, timing statistics, and side-effect cleanup mechanisms.

> [!CAUTION]
> 早期开发阶段请勿用于生产环境。
>
> Do not use in production during early development.

## 1. Key Capabilities
- Page readiness, resource loading, page visibility, page-leave confirmation, and unload handling.
- Element mounting, updating, unmounting, and remounting.
- Popover API, `<dialog>`, `command` attribute, and View Transitions.
- `scheduler.postTask`, `requestIdleCallback`, and `content-visibility`.
- `ResizeObserver`, `IntersectionObserver`, and custom element upgrades.
- Trusted Types for safe DOM writing.
- SSR environment support.
- Cross-framework `mount / update / unmount` contract.

## 2. Installation and Build
The project has no third-party runtime dependencies; all dependencies are only for building and testing purposes.

```bash
npm install
npm run build
npm test
npm run dev
```

The build produces three artifacts:

| File | Format | Description |
|---|---|---|
| `dist/lifecycle-kit.esm.js` | ESM | Modern bundlers and native ES modules |
| `dist/lifecycle-kit.cjs` | CommonJS | Node or legacy toolchains |
| `dist/lifecycle-kit.iife.js` | IIFE | Direct `<script>` import in browsers, minified output |

The `exports` field in `package.json` points to the `dist` directory, so you need to build before using the package entry.

## 3. Quick Start

### 3.1 No build required: Using auto.js

```html
<script src="auto.js"></script>
<script>
LC.on('mount', (el) => {
  console.log('mounted', el);
});

LC.on('popoverOpen', (el) => {
  console.log('popover opened', el.id);
});
</script>

<div data-lc-mount="initCard">...</div>
<div popover id="menu">...</div>
```

`auto.js` is a classic script that contains the full implementation and performs initialization automatically. It does not depend on the npm build output. Once loaded, it registers `window.LC` and `window.LifecycleKit`, and automatically initializes declarative bindings and native capabilities.

### 3.2 Using the build output in the browser

```html
<script src="dist/lifecycle-kit.iife.js"></script>
<script>
LC.on('mount', (el) => {
  console.log('mounted', el);
});

LC.on('popoverOpen', (el) => {
  console.log('popover opened', el.id);
});
</script>

<div data-lc-mount="initCard">...</div>
<div popover id="menu">...</div>
```

The IIFE entry registers `window.LC` and `window.LifecycleKit` in the browser, both referencing the same lifecycle instance.

### 3.3 Using ESM

```js
import { createLifecycle } from 'lifecycle-kit';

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

You can also directly use the default exported singleton:

```js
import LC from 'lifecycle-kit';

LC.on('visibilityChange', (hidden) => {
  console.log(hidden ? 'hidden' : 'visible');
});
```

## 4. Configuration Options

`createLifecycle(options)` supports the following options:

| Option | Type | Default | Description |
|---|---|---|---|
| `debug` | `boolean` | `false` | Output debug logs and print timing statistics in a table |
| `ssr` | `boolean` | Auto-detected | `true` when `window`/`document` is unavailable |
| `autoBoot` | `boolean` | `true` | Automatically bind native capabilities and start declarative bindings after creation |
| `hookTimeout` | `number` | `3000` | Unified timeout for async hooks, in milliseconds |
| `domEvents` | `boolean` | `true` | Whether to dispatch `lc:*` CustomEvents |
| `onError` | `(err, payload) => void` | — | Error callback |
| `onMetric` | `(metric) => void` | — | Callback for hook timing statistics |
| `logger` | `(event) => void` | — | Custom logging function |

The `payload` of `onError` contains `type`, `hookId`, `element`, `meta`, `fatal`, and `error`. `onMetric` receives `{ type, hookId, cost, start, end }`.
