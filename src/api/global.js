// 职责：全局挂载

import singleton, { createLifecycle, VERSION } from '../lifecycle.js';

singleton.createLifecycle = createLifecycle;
singleton.VERSION = VERSION;

export function installGlobal(
  target = typeof window !== 'undefined' ? window : globalThis,
  instance = singleton,
) {
  if (!target) return instance;
  target.LC = instance;
  target.LifecycleKit = instance;
  return instance;
}

if (typeof window !== 'undefined') {
  installGlobal(window);
  singleton.boot();
}

export default singleton;
