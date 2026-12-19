// 职责：SSR 支持

/**
 * 检测 SSR 环境。
 * @returns {boolean} 是否 SSR
 */
export function isSSR() {
  return typeof window === 'undefined' || typeof document === 'undefined';
}

/**
 * 提示 SSR 下的 DOM hook。
 * @param {string} type hook 类型
 * @param {object} [logger] 日志器
 * @returns {void}
 */
export function warnSSR(type, logger) {
  if (logger && typeof logger.warn === 'function') {
    logger.warn(`[SSR] hook "${type}" 已注册为 no-op`);
  }
}
