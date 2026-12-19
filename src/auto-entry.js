// 职责：自动安装入口（IIFE / auto.js 构建专用，默认导出单例）

import singleton from './lifecycle.js';
import { autoInstall } from './api/global.js';

const target = typeof window !== 'undefined' ? window : globalThis;
autoInstall(target);

export default singleton;
