# CHANGELOG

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