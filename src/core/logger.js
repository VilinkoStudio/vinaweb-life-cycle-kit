// 职责：日志工具

/**
 * 创建带自定义 logger 的日志器。
 * @param {object} [options] 生命周期 options
 * @returns {{ debug: Function, info: Function, warn: Function, error: Function, log: Function }} 日志器
 */
export function createLogger(options = {}) {
  function emit(level, message, meta = {}) {
    if (typeof options.logger === 'function') {
      try {
        options.logger({ level, message, ...meta });
      } catch {
      }
    }
    if (options.debug && typeof console !== 'undefined') {
      const fn = console[level] || console.log;
      if (typeof fn === 'function') fn.call(console, `[lifecycle-kit] ${message}`, meta);
    }
  }

  return {
    debug: (message, meta) => emit('debug', message, meta),
    info: (message, meta) => emit('info', message, meta),
    warn: (message, meta) => emit('warn', message, meta),
    error: (message, meta) => emit('error', message, meta),
    log: (message, meta) => emit('log', message, meta),
  };
}
