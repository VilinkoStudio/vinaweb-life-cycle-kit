// 职责：Trusted Types 封装

const policies = new Map();

function normalizeOptions(options = {}) {
  if (typeof options === 'string') {
    return { mode: 'auto', name: options, clearOnDispose: true };
  }
  return {
    mode: options.trustedTypes ?? 'auto',
    name: options.trustedTypesPolicyName ?? options.trustedTypesPolicy ?? 'lifecycle-kit',
    logger: options.logger,
    clearOnDispose: options.clearOnDispose !== false,
  };
}

function resolveOptions(scope, options) {
  if (options) return normalizeOptions(options);
  if (scope?._lc?.options) return normalizeOptions(scope._lc.options);
  return normalizeOptions({});
}

function getPolicy(options) {
  const { mode, name, logger } = normalizeOptions(options);
  if (mode === false || mode === 'off' || mode === 'false') return null;
  if (typeof window === 'undefined' || !window.trustedTypes) {
    if (mode === 'strict') throw new Error('Trusted Types 不可用（strict 模式）');
    return null;
  }
  if (typeof window.trustedTypes.createPolicy !== 'function') {
    if (mode === 'strict') throw new Error('Trusted Types createPolicy 不可用（strict 模式）');
    return null;
  }
  const cached = policies.get(name);
  if (cached !== undefined) return cached;
  try {
    const policy = window.trustedTypes.createPolicy(name, {
      createHTML: (s) => s,
      createScriptURL: (s) => s,
    });
    policies.set(name, policy);
    return policy;
  } catch (err) {
    policies.set(name, null);
    if (mode === 'strict') {
      throw new Error(`Trusted Types policy "${name}" 创建失败（strict 模式）`, {
        cause: err,
      });
    }
    if (mode === true && typeof logger === 'function') {
      try {
        logger({ level: 'warn', message: `Trusted Types policy "${name}" 创建失败` });
      } catch {
      }
    }
    return null;
  }
}

/**
 * 获取 Trusted Types policy。
 * @param {object|string} [options] 生命周期选项或 policy 名称
 * @returns {object|null} policy
 */
export function getTrustedTypesPolicy(options) {
  return getPolicy(options);
}

/**
 * 安全写入 HTML。
 * @param {object} scope Scope
 * @param {Element} el 元素
 * @param {string} html HTML 字符串
 * @param {object} [options] 生命周期选项，clearOnDispose:false 可保留内容
 * @returns {void}
 */
export function safeHTML(scope, el, html, options) {
  if (!el) return;
  const resolved = resolveOptions(scope, options);
  const policy = getPolicy(resolved);
  const content = policy ? policy.createHTML(String(html)) : String(html);
  el.innerHTML = content;
  if (resolved.clearOnDispose && scope && typeof scope.onCleanup === 'function') {
    scope.onCleanup(() => {
      const current = getPolicy(resolved);
      el.innerHTML = current ? current.createHTML('') : '';
    });
  }
}

/**
 * 安全设置属性。
 * @param {object} scope Scope
 * @param {Element} el 元素
 * @param {string} name 属性名
 * @param {string} value 属性值
 * @param {object} [options] 生命周期选项，clearOnDispose:false 可保留属性
 * @returns {void}
 */
export function safeSetAttribute(scope, el, name, value, options) {
  if (!el) return;
  el.setAttribute(name, value);
  const resolved = resolveOptions(scope, options);
  if (resolved.clearOnDispose && scope && typeof scope.onCleanup === 'function') {
    scope.onCleanup(() => el.removeAttribute(name));
  }
}
