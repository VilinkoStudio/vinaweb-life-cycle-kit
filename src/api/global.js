// 职责：全局挂载（显式调用，模块加载本身无副作用）

import singleton, { createLifecycle, VERSION } from '../lifecycle.js';

/**
 * 安装全局单例。
 * @param {object} [target] 目标对象
 * @param {object} [instance] 生命周期实例
 * @returns {object} 实例
 */
export function installGlobal(
  target = typeof window !== 'undefined' ? window : globalThis,
  instance = singleton,
) {
  if (!target) return instance;
  instance.createLifecycle = createLifecycle;
  instance.VERSION = VERSION;
  target.LC = instance;
  target.LifecycleKit = instance;
  return instance;
}

/**
 * 安装全局单例并自动 boot。仅供 IIFE / auto.js 构建入口调用。
 * @param {object} [target] 目标对象
 * @param {object} [instance] 生命周期实例
 * @returns {object} 实例
 */
export function autoInstall(target, instance) {
  const resolved = installGlobal(target, instance);
  resolved.boot();
  return resolved;
}

export default singleton;
