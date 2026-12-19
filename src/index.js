// 职责：库主入口（纯 ESM/CJS，导入时无副作用、不自动 boot）

export { createLifecycle, VERSION } from './lifecycle.js';
export { default } from './lifecycle.js';
export { installGlobal, autoInstall } from './api/global.js';
