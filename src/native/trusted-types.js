// 职责：Trusted Types 封装（实际净化与校验，而非直接放行原始字符串）

const policies = new Map();

/** 可能携带可执行内容的标签，需整体移除。 */
const DANGEROUS_TAGS = [
  'script', 'style', 'iframe', 'object', 'embed', 'link',
  'meta', 'base', 'form', 'svg', 'math', 'template',
];

/** 可能触发脚本执行的 URL 属性值协议。 */
const DANGEROUS_SCHEME = /^\s*(?:javascript|vbscript|data\s*:\s*(?:text\/html|image\/svg\+xml))/i;

/** 需要校验协议的属性名。 */
function isURIAttribute(name) {
  const lower = String(name).toLowerCase();
  return (
    lower === 'href' || lower === 'src' || lower === 'action' ||
    lower === 'formaction' || lower === 'poster' || lower === 'background' ||
    lower === 'xlink:href' || lower.endsWith(':href') || lower.endsWith(':src')
  );
}

/** 事件处理器或可执行文档属性。 */
function isExecutableAttribute(name) {
  const lower = String(name).toLowerCase();
  return /^on[a-z]/.test(lower) || lower === 'srcdoc';
}

/** 对 HTML 字符串做基础净化，移除脚本标签、事件处理器与危险协议。 */
export function sanitizeHTML(raw) {
  let s = String(raw);
  for (const tag of DANGEROUS_TAGS) {
    s = s.replace(
      new RegExp(`<\\s*${tag}\\b[^>]*>[\\s\\S]*?<\\s*\\/\\s*${tag}\\s*>`, 'gi'),
      '',
    );
    s = s.replace(new RegExp(`<\\s*${tag}\\b[^>]*\\/?>`, 'gi'), '');
  }
  // 移除 on* 事件处理器属性
  s = s.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  // 清除 URL 属性中的危险协议
  s = s.replace(
    /(\s(?:[a-z-]+:)?(?:href|src|action|formaction|poster|background)\s*=\s*["']?)\s*(?:javascript|vbscript|data\s*:\s*(?:text\/html|image\/svg\+xml))[^"'\s>>]*/gi,
    '$1',
  );
  return s;
}

/** 校验脚本/资源 URL 协议，拒绝可执行伪协议。 */
function sanitizeScriptURL(raw) {
  const s = String(raw);
  if (DANGEROUS_SCHEME.test(s)) {
    throw new Error('Trusted Types: 拒绝不安全的脚本 URL');
  }
  return s;
}

/** 校验待设置的属性名与值，拒绝可执行属性与危险协议。 */
function validateAttribute(name, value) {
  const key = String(name);
  if (isExecutableAttribute(key)) {
    throw new Error(`Trusted Types: 拒绝设置可执行属性 "${key}"`);
  }
  if (isURIAttribute(key) && DANGEROUS_SCHEME.test(String(value))) {
    throw new Error(`Trusted Types: 拒绝设置危险协议的 URL 属性 "${key}"`);
  }
  if (key.toLowerCase() === 'style' && /expression\s*\(|javascript\s*:/i.test(String(value))) {
    throw new Error('Trusted Types: 拒绝设置包含可执行表达式的 style');
  }
}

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
      createHTML: (s) => sanitizeHTML(s),
      createScriptURL: (s) => sanitizeScriptURL(s),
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
 * 安全写入 HTML：先净化，再经 Trusted Types policy 转换。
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
  const clean = sanitizeHTML(html);
  const content = policy ? policy.createHTML(clean) : clean;
  el.innerHTML = content;
  if (resolved.clearOnDispose && scope && typeof scope.onCleanup === 'function') {
    scope.onCleanup(() => {
      const current = getPolicy(resolved);
      el.innerHTML = current ? current.createHTML('') : '';
    });
  }
}

/**
 * 安全设置属性：校验属性名与值后写入。
 * @param {object} scope Scope
 * @param {Element} el 元素
 * @param {string} name 属性名
 * @param {string} value 属性值
 * @param {object} [options] 生命周期选项，clearOnDispose:false 可保留属性
 * @returns {void}
 */
export function safeSetAttribute(scope, el, name, value, options) {
  if (!el) return;
  validateAttribute(name, value);
  el.setAttribute(name, value);
  const resolved = resolveOptions(scope, options);
  if (resolved.clearOnDispose && scope && typeof scope.onCleanup === 'function') {
    scope.onCleanup(() => el.removeAttribute(name));
  }
}
