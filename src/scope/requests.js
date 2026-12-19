// 职责：托管 fetch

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
  return globalThis.fetch(url, { ...options, signal: scope.signal });
}
