# CHANGELOG

### 202612242325UTC+8
- 修复 `tyles/index.d.ts` 公共类型声明泛型严谨性问题
- 修复全局状态污染问题
- 修复 Trusted Types 集成
- 解除 sync hook 对 async 的跳过与 `Promise` 忽略，改为等待 `settle` 后收敛
- 解除 ready 同步 hook 对async 函数的硬性跳过，支持异步初始化
- 调整 reset 语义避免错误静默
- 移除不再使用的 `isAsyncFunction` 导入，复用 `isPromise`
- 对 `namespace()` 增加合法性校验
- `run/runSync/simulate` 通过闭包引用调度器，不再依赖公共对象属性
- 修复观察器，当 `bindings` 为空时断开观察器，避免无元素时长期运行
- 新增 `src/core/internals.js`（WeakMap），lc 不再挂载 `_registry/_scheduler/_logger`，内部模块经访问器获取
- 新增 `reset()` 默认保留 hook，仅 `{ clearHooks: true }` 时清空注册表
- 新增 未配置 `onError` 时不再完全静默，输出 `console.warn`