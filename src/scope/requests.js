// 职责：托管 fetch

/**
 * 合并 scope 取消信号与调用方传入的信号，任一取消都会中止请求。
 * @param {object} scope Scope
 * @param {AbortSignal} [userSignal] 调用方信号
 * @returns {AbortSignal} 合并后的信号
 */
function mergeSignal(scope, userSignal) {
  const scopeSignal = scope?.signal;
  if (userSignal && userSignal !== scopeSignal && typeof AbortSignal !== 'undefined') {
    if (typeof AbortSignal.any === 'function') {
      return AbortSignal.any([scopeSignal, userSignal].filter(Boolean));
    }
    const controller = new AbortController();
    const abort = (reason) => {
      try {
        controller.abort(reason);
      } catch {
        controller.abort();
      }
    };
    for (const signal of [scopeSignal, userSignal]) {
      if (!signal) continue;
      if (signal.aborted) {
        abort(signal.reason);
        break;
      }
      signal.addEventListener('abort', () => abort(signal.reason), { once: true });
    }
    return controller.signal;
  }
  return userSignal ?? scopeSignal;
}

/**
 * 托管 fetch。
 * @param {object} scope Scope
 * @param {string|URL} url 地址
 * @param {RequestInit} [options] fetch 选项
 * @returns {Promise<Response>} 响应
 */
export function managedFetch(scope, url, options = {}) {
  if (typeof globalThis.fetch !== 'function') {
    return Promise.reject(new Error('fetch is not available in this environment'));
  }
  return globalThis.fetch(url, {
    ...options,
    signal: mergeSignal(scope, options.signal),
  });
}
