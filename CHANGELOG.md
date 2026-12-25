# CHANGELOG

### 202612260000UTC+8
- 修复 `element.js` 的 `reset()` 未注销 registry 中元素 hook 的问题：在清空 `hookIds` 前调用 `unregisterRecordHooks`、清空 `hookFns` 并删除 `bindings`/`scopes` 记录，避免 reset 后重新绑定导致旧副作用重复执行。
- 修复 `native/attr-proxy.js` 的 `proxyMap` 为按实例隔离的 `WeakMap<lc, Map>`，消除 `props()` 代理跨实例串号。
- 修复 `scope/requests.js` 的 `managedFetch` 覆盖调用方 `signal`：新增 `mergeSignal` 合并 scope 与用户信号（优先 `AbortSignal.any`，回退手动组合），取消请求不再失效。
- 修复 `core/scheduler.js` 中 sync hook 返回 Promise 时指标失真：`metric` 延后到 Promise settle 后按真实耗时打点，异步失败补记 `error` 指标；并在所有失败/超时路径调用 `releaseOnce` 撤销 once 标记以允许重试。
- 修复 `core/once.js` 新增 `unmarkOnce` / `store.unmarkRun`，once hook 抛错或超时后可重试。
- 修复 `core/hook-kind.js` 新增 `normalizeHookKind` 校验 `kind`，拼错时告警并回退 `sync`，不再静默执行。
- 修复 `core/hook-registry.js` 使 `options.seq` 真正参与排序（内部 `id` 仍唯一自增），并强化 `test/core.test.js` 的 seq 排序用例。
- 修复 `types/index.d.ts` 与实现不符：`scope/timers.js` 与 `scope/scope.js` 的 `setTimeout`/`setInterval` 支持 `...args` 并透传给回调。
- 修复 `runtime/element-state.js` 元素状态机跨实例共享：新增 `createStateStore()` 实例级表与 `bindStateStore()` 路由，模块级 API 保留兼容。
- 修复 `dom/resources.js` 的 `RESOURCE_TAGS` 增加 `IMAGE` 并按大写归一匹配 SVG `<image>`；移除 `Symbol.for` 全局标记改为按实例隔离的 `WeakSet`，`native/lazy.js` 复用同一标记集合。
- 修复 `api/events.js` 桥接事件：优先派发到已连接元素（冒泡到 document 保持兼容）、附加 `lcId` 实例标识、`safeDetail` 脱敏跳过内部对象与函数，不再泄露 `signal`/`onCleanup`。
- 修复 `native/view-transition.js` 吞错与返回类型不一致：两分支统一返回 `updateFn` 结果、`afterTransition.raw` 语义一致，原生分支 `updateFn` 失败时向上抛出且不派发 `afterTransition`。
- 修复 `native/trusted-types.js` 的 `safeHTML` 双重净化（有 policy 直接传原始 html，统一只净化一次），`DROP_TAGS` 增加 `noembed`/`noframes`/`plaintext`/`xmp` 消除 mutation-XSS 面。
- 修复 `core/logger.js` 兼容 `{ warn }` 对象形态的 `options.logger`，与 scheduler 判断一致。
- 清理 `lifecycle.js`/`core/errors.js` 中的空壳调用与 `core/order.js` 未参与比较的 `index`。
- 修复 `test/architecture.test.js` 的 `makeDOM()` 全局改写：新增 `test.afterEach` 还原全局，消除隐式顺序依赖。
- 修复 `npm test` 脚本为 `node --test`（跨 Node 18/20/22 自动发现用例）；修正 CHANGELOG 顶部日期串位及 `isAsyncFunction` 口径。

### 202612252242UTC+8
- 新增 `hook-kind.js` 的 `createHookKindStore()`，使 `defineHook` 写入实例级表，并由 `reset()` 调用 `hookKinds.clear()` 回收自定义类型。
- 新增 `once.js` 的 `createOnceStore()`，以实例级 `WeakMap` 标记表消除两个实例对同一元素 `hookId` 重叠导致的串号，并由 `reset()` 清空。
- 优化 `trusted-types.js` 的 `policies` 为 `WeakMap<lc, Map>` 按实例缓存。
- 移除 `errors.js` / `metrics.js` 中“先到先得”的全局 `defaultOptions`，实例选项统一走 `lc.options`，并通过 `internals.js` 注入 `scheduler`，无 `lc` 的独立调用保留模块级兼容回退。
- 修复 `sanitizeHTML` 从纯正则改为 `DOMParser` + 标签/属性白名单净化，抗 `<scr<script>ipt>` 重构、事件属性、`java\nscript:` 编码绕过，无 `DOMParser` 时退化为纯文本转义（绝不返回可执行标记），并修复 `[^"'\s>>]` 重复 `>` 与半截属性值问题，`template`/`svg` 改为解包保留安全子节点而非整段删除，同时明确无原生 Trusted Types 时仍是白名单净化并需配合 CSP。
- 修复 `declarative.js` 的 `resolveRef` 限制为自有属性（`hasOwnProperty`），拒绝 `constructor` / `__proto__` 等原型链成员。
- 修复 `element.js` 的 `bindings` / `scopes` 改为 `WeakMap`，新增 `tracked` 集合存 `WeakRef(el)` 并在遍历时清理已回收引用，元素 scope 释放时 `detach()` 从 `rootScope.children` 移除以切断 “rootScope → 子 scope → cleanup 闭包 → record → el” 强引用链，同时注销 `registry` 中的该元素 hook，observer 在无绑定时断开。
- 优化 `syncConnections` 仍为 O(绑定数) 遍历的取舍说明，以 `WeakRef` 回收 + 按需断开缓解，未改为基于 mutation 的增量定位，并说明 `boot.js` / `upgrade.js` / `element.js` 三个 document 级 observer 职责不同而未合并。
- 修复 `errors.js` 中 `fatal` 不再在遍历中 `throw`，仅作严重级别标记（`payload.fatal` + `onError`）上报，与 `Scope.dispose` 容错语义一致。
- 修复 `scheduler.js` 的 `runSync`，返回 `Promise` 的 hook 将桥接事件延后到 settle 后触发，与 `runDeferred` 时序一致，返回值仅含同步结果并注释说明。
- 优化 `element.js` 将四处重复的 `if(!transition){resetState;transition}` 抽为 `forceTransition()`，并补内存不变量注释。
- 移除 `boot.js` 中与 `lifecycle.js:345` 重复的 `bindViewTransition` 调用。
- 优化 SSR 分支清理路径注释，澄清 `root().createChild()` 创建的是 `rootScope` 子 scope，`reset()` 中 `rootScope.dispose()` 会递归 dispose 它，清理路径明确。
- 优化 `rollup.config.js` 以 `package.json.version` 为单一真相并在构建期注入 `VERSION`，新增测试断言两者一致。
- 修复 `package.json` 发布文件与 `sideEffects` 配置，移除不存在的 `docs.md`，补入 `README.en.md` / `SECURITY.md` / `CHANGELOG.md` / `CONTRIBUTING.md`，并将 `sideEffects` 由 `false` 改为列出有副作用入口以避免打包器消除 `import 'lifecycle-kit/auto'`。
- 优化类型三处来源，保留 JSDoc + 手写 `d.ts` + `contract.ts` / `contract.test.js` 一致性校验，未重构为单一 TS 源以控制改动面并通过契约测试防漂移。
- 优化 `isAsyncFunction`、`runParallel` 的保留决策：`isAsyncFunction` 已改为基于 `Object.prototype.toString.call` 的静态判断（仅作提示、调度以 `isPromise(result)` 为准），并被 `hardening2.test.js` 引用，删除会破坏兼容；`runParallel` 作为公开导出保留以维持兼容。
- 移除空文件 `test/tree.md`。
- 新增 `test/architecture.test.js` 9 项用例，覆盖多实例隔离、`DOMParser` 白名单抗绕过、`resolveRef` 原型链、`fatal` 不中断、异步事件时序、`Scope` detach/remount、版本一致性。

### 202612242344UTC+8
- 修复 `src/core/errors.js` 错误队列无界增长问题，新增 `DEFAULT_MAX_ERRORS = 100` 与 `maxErrors` 选项，`appendError` 超出上限时丢弃最旧条目以避免 `error` / `element` 引用长期滞留，并同步在类型声明中加入 `maxErrors?: number`
- 修复 `src/core/scheduler.js` 中 `isAsyncFunction` 判断不可靠问题，改用 `Object.prototype.toString.call(fn) === '[object AsyncFunction]'` 结合 `constructor.name` 判断，并明确其仅作静态提示、调度期以 `isPromise(result)` 为准且复用该判断
- 移除 `src/core/scheduler.js` 中脆弱的函数源码正则判断
- 移除 `runSync` 末尾冗余的 `finish('complete')`，使异步 hook 的 signal 延后到 Promise settle 后收敛
- 修复 `test/hardening.test.js` 中与上述 signal 收敛语义相关的断言
- 修复 `src/core/order.js` 深度递归隐患，将递归 `depthOf` 改为显式栈 + 三色标记的迭代 DFS，配合 `scheduled` 去重，复杂度 O(V+E)，6000 层父子链与环均不栈溢出
- 修复 `src/scope/scope.js` 中 `Scope.dispose()` 异常处理掩盖问题，汇总所有清理错误并返回 `unknown[]`，子作用域错误由其自身上报、父级仅收集不重复上报，其余清理仍继续执行，并同步更新类型声明 `dispose(): unknown[]`
- 修复 `src/scope/scope.js`、`src/native/posttask.js` 中 `postTask` 回退语义偏差，回退路径尊重 `AbortSignal`（取消未执行任务并以 `AbortError` 拒绝），统一使用宏任务（`background` 优先 `requestIdleCallback`），不再用 `queueMicrotask` 造成 `user-blocking` 与原生 task 级语义不一致
- 优化类型声明与实现分离，`types/index.d.ts`、`types/contract.ts`、`tsconfig.types.json`、`test/contract.test.js` 的 typecheck 改为 `tsc -p tsconfig.types.json`，通过 `contract.ts` 编译期覆盖全部公共 API
- 新增契约测试，比对运行时导出、`Lifecycle` / `Scope` 方法集合与 `.d.ts` 声明一致性
- 修复仓库地址不一致，`package.json`、`SECURITY.md` 的 `repository` / `homepage` / `bugs` 及安全报告链接统一为 `VilinkoStudio/vinaweb-life-cycle-kit`

### 202612242325UTC+8
- 修复 `tyles/index.d.ts` 公共类型声明泛型严谨性问题
- 修复全局状态污染问题
- 修复 Trusted Types 集成
- 解除 sync hook 对 async 的跳过与 Promise 忽略，改为等待 settle 后收敛
- 解除 ready 同步 hook 对async 函数的硬性跳过，支持异步初始化
- 调整 reset 语义避免错误静默
- 移除不再使用的 `isAsyncFunction` 导入，复用 `isPromise`
- 对 `namespace()` 增加合法性校验
- `run/runSync/simulate` 通过闭包引用调度器，不再依赖公共对象属性
- 修复观察器，当 `bindings` 为空时断开观察器，避免无元素时长期运行
- 新增 `src/core/internals.js`（WeakMap），lc 不再挂载 `_registry/_scheduler/_logger`，内部模块经访问器获取
- 新增 `reset()` 默认保留 hook，仅 `{ clearHooks: true }` 时清空注册表
- 新增 未配置 `onError` 时不再完全静默，输出 `console.warn`