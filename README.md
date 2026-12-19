# VinaWeb Life Cycle Kit
A front-end web page lifecycle scheduling library with zero runtime dependencies.    
The unified `hook` model handles page lifecycle, element lifecycle, and browser native capabilities, providing controllable scheduling order, error isolation, time consumption statistics, and side effect cleanup mechanisms.

> [!CAUTION]
> 早期开发阶段请勿用于生产环境。
> 
> Do not use in production environments during the early development phase.

## 1. Main Capabilities:
- Page readiness, resource loading, page visibility, leave confirmation, and unload handling.
- Element mounting, updating, unmounting, and remounting.
- Popover API, `<dialog>`, `command` attribute, View Transitions.
- `scheduler.postTask`, `requestIdleCallback`, `content-visibility`. - `ResizeObserver`, `IntersectionObserver`, and custom element upgrades.
- Trusted Types for secure writing.
- SSR environment support.
- Cross-framework `mount / update / unmount` contract.

## 2. Installation and Build
The project has no third-party dependencies during runtime; all dependencies are solely for building and testing purposes.

```bash
npm install
npm run build
npm test
npm run dev
```

The construction produces three products:

| File | Format | Description |
|---|---|---|
| `dist/lifecycle-kit.esm.js` | ESM | Modern Packers and Native Modules |
| Use of | `dist/lifecycle-kit.cjs` | CommonJS | Node or old tool chain |
| `dist/lifecycle-kit.iife.js` | IIFE | browser'<script>' directly imported, compressed output |

The'exports' in'package.json' points to the'dist' directory, so you need to perform a build before using the package entry.

## 3. Quick start

### 3.1 No need to build: Using auto.js

```html
<script src="auto.js"></script>
<script>
LC.on ('mount', () = >
console.log ('mounted', el);
  });

LC.on ('popoverOpen', (el) = >
console.log ('popover opened', el.id);
  });
</script>

<div data-lc-mount="initCard">...</div>
<div popover id="menu">...</div>
```

'auto.js' is a classic script that contains the full implementation and automatically completes initialization, and does not depend on the npm build product. After being introduced, it will register `window.LC` and `window.LifecycleKit`, and automatically initiate declarative binding and native capabilities.

### 3.2 Building products with browsers

```html
<script src="dist/lifecycle-kit.iife.js"></script>
<script>
LC.on ('mount', () = >
console.log ('mounted', el);
  });

LC.on ('popoverOpen', (el) = >
console.log ('popover opened', el.id);
  });
</script>

<div data-lc-mount="initCard">...</div>
<div popover id="menu">...</div>
```

The IIFE entry will register'window.LC' and'window.LifecycleKit' in the browser, both pointing to the same life cycle instance.

### 3.3 Use of ESM

```js
import from'lifecycle-kit';

const lc = createLifecycle({
  debug: false,
  autoBoot: true,
  hookTimeout: 3000,
  onError(err, payload) {
console.error ('[lifecycle]', payload.type, err);
  },
});

lc.on ('mount', (ctx) = > {
console.log ('mounted', ctx.el);
});
```

You can also directly use the default exported singleton:

```js
import LC from'lifecycle-kit';

LC.on ('visibilityChange', (hidden) = >
  console.log(hidden ? 'hidden' : 'visible');
})
```

## 4. Configuration items

'createLifecycle (options)' supports the following configurations:

|option|stypes| default values|description|
|---|---|---|---|
| `debug` | `boolean` | `false` | output debugging logs and print the time consumption statistics in a table|
|'ssr' |'boolean' | Auto-detect |'true' when there is no'window'/'document' |
After the | `autoBoot` | `boolean` | `true` | is created, the native capabilities are automatically bound and declarative binding is started|
| `hookTimeout` | `number` | `3000` | uniform timeout period of the asynchronous hook, in milliseconds|
| `domEvents` | `boolean` | `true` | Whether to send'lc: *'CustomEvent |
|'onError' | '(err, payload) => void' |--| Error callback|
|'onMetric' | '(metric) => void' |--|Callback of hook time consumption statistics |
|'logger' | '(event) => void' |--|customized log function|

The 'payload' of 'onError' contains 'type','hookId','element','meta','fatal', and 'error'. `onMetric` receives `{ type, hookId, cost, start, end }`.
