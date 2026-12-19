// 职责：Trusted Types 封装

let policy = null;
let initialized = false;

function getPolicy() {
  if (initialized) return policy;
  if (
    typeof window !== 'undefined' &&
    window.trustedTypes &&
    typeof window.trustedTypes.createPolicy === 'function'
  ) {
    initialized = true;
    try {
      policy = window.trustedTypes.createPolicy('lifecycle-kit', {
        createHTML: (s) => s,
        createScriptURL: (s) => s,
      });
    } catch {
      policy = null;
    }
  }
  return policy;
}

/**
 * 获取 policy。
 * @returns {object|null} policy
 */
export function getTrustedTypesPolicy() {
  return getPolicy();
}

/**
 * 安全写入 HTML。
 * @param {object} scope Scope
 * @param {Element} el 元素
 * @param {string} html HTML 字符串
 * @returns {void}
 */
export function safeHTML(scope, el, html) {
  if (!el) return;
  const currentPolicy = getPolicy();
  const content = currentPolicy ? currentPolicy.createHTML(String(html)) : String(html);
  el.innerHTML = content;
  if (scope && typeof scope.onCleanup === 'function') {
    scope.onCleanup(() => {
      const p = getPolicy();
      el.innerHTML = p ? p.createHTML('') : '';
    });
  }
}

/**
 * 安全设置属性。
 * @param {object} scope Scope
 * @param {Element} el 元素
 * @param {string} name 属性名
 * @param {string} value 属性值
 * @returns {void}
 */
export function safeSetAttribute(scope, el, name, value) {
  if (!el) return;
  el.setAttribute(name, value);
  if (scope && typeof scope.onCleanup === 'function') {
    scope.onCleanup(() => el.removeAttribute(name));
  }
}
