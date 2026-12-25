// 职责：Trusted Types 封装与 HTML 白名单净化

/**
 * policy 按 lifecycle 实例隔离，避免多实例同名 policy 共享闭包导致选项解耦。
 * WeakMap 以 lc 为键，实例被回收时其 policy 缓存一并回收。
 */
const policiesByLc = new WeakMap();
/** 无实例上下文（直接调用 getTrustedTypesPolicy）时的兼容缓存。 */
const fallbackPolicies = new Map();

function policyCacheFor(lc) {
  if (lc && (typeof lc === 'object' || typeof lc === 'function')) {
    let cache = policiesByLc.get(lc);
    if (!cache) {
      cache = new Map();
      policiesByLc.set(lc, cache);
    }
    return cache;
  }
  return fallbackPolicies;
}

/** 整段移除（含子节点）的危险标签。 */
const DROP_TAGS = new Set([
  'script', 'style', 'iframe', 'object', 'embed', 'link', 'meta', 'base', 'form', 'noscript',
  // noembed / noframes 的内容在浏览器里会被当作原始文本再解析，不能解包保留子节点
  'noembed', 'noframes', 'plaintext', 'xmp',
]);

/** 允许保留的标签白名单（不在白名单的标签解包，仅保留安全子节点与文本）。 */
const ALLOWED_TAGS = new Set([
  'a', 'abbr', 'b', 'blockquote', 'br', 'caption', 'code', 'col', 'colgroup', 'dd', 'del',
  'details', 'div', 'dl', 'dt', 'em', 'figcaption', 'figure', 'h1', 'h2', 'h3', 'h4', 'h5',
  'h6', 'hr', 'i', 'img', 'ins', 'li', 'mark', 'ol', 'p', 'pre', 'q', 's', 'section', 'small',
  'span', 'strong', 'sub', 'summary', 'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead',
  'time', 'tr', 'u', 'ul', 'wbr',
]);

/** 允许保留的属性白名单。 */
const ALLOWED_ATTRS = new Set([
  'href', 'src', 'alt', 'title', 'class', 'id', 'style', 'target', 'rel', 'colspan', 'rowspan',
  'datetime', 'dir', 'lang', 'role', 'width', 'height', 'loading', 'aria-label', 'aria-hidden',
]);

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

/** 校验 URL 是否安全：剔除控制字符与空白后再判定协议，防止 java\nscript: 绕过。 */
function isSafeURL(value) {
  const s = String(value).replace(/[\u0000-\u001F\u007F\s]+/g, '').toLowerCase();
  if (!s || s.startsWith('#') || s.startsWith('/') || s.startsWith('./') || s.startsWith('../')) {
    return true;
  }
  // 不含冒号的相对路径（如 "x"、"img/a.png"）安全
  if (!s.includes(':')) return true;
  return /^(?:https?|mailto|tel|ftp):/.test(s) ||
    /^data:image\/(?:png|jpeg|gif|webp);base64,/.test(s);
}

function escapeText(raw) {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getDOMParser() {
  return globalThis.DOMParser ?? globalThis.window?.DOMParser ?? null;
}

/**
 * 基于 DOMParser + 标签/属性白名单净化 HTML。
 * 不使用正则解析 HTML，避免 <scr<script>ipt>、畸形标签、属性编码等绕过。
 * 无 DOMParser 环境（纯 SSR）时退化为纯文本转义，绝不返回可执行标记。
 * @param {string} raw 原始 HTML
 * @returns {string} 净化后的 HTML
 */
export function sanitizeHTML(raw) {
  const s = String(raw ?? '');
  const Parser = getDOMParser();
  if (!Parser) return escapeText(s);

  const doc = new Parser().parseFromString(s, 'text/html');
  const out = doc.createElement('div');

  function cleanChildren(source, target) {
    for (const child of Array.from(source.childNodes)) {
      if (child.nodeType === 3) {
        target.appendChild(doc.createTextNode(child.nodeValue));
      } else if (child.nodeType === 1) {
        const tag = child.tagName.toLowerCase();
        if (DROP_TAGS.has(tag)) continue;
        if (!ALLOWED_TAGS.has(tag)) {
          // 非危险但不在白名单的标签：解包保留安全子节点（template 走 content）
          cleanChildren(child.content ?? child, target);
          continue;
        }
        const el = doc.createElement(tag);
        for (const attr of Array.from(child.attributes)) {
          const name = attr.name.toLowerCase();
          if (!ALLOWED_ATTRS.has(name) || isExecutableAttribute(name)) continue;
          const value = attr.value;
          if (isURIAttribute(name)) {
            // 危险协议属性置空，保留结构（兼容 <a href="javascript:..."> -> <a href="">）
            el.setAttribute(name, isSafeURL(value) ? value : '');
            continue;
          }
          if (name === 'style' && /expression\s*\(|javascript\s*:|url\s*\(\s*['"]?\s*javascript:/i.test(value)) {
            continue;
          }
          el.setAttribute(name, value);
        }
        cleanChildren(child, el);
        target.appendChild(el);
      }
      // 注释、处理指令等节点一律丢弃
    }
  }

  cleanChildren(doc.body, out);
  return out.innerHTML;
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
    return { mode: 'auto', name: options, clearOnDispose: true, lc: null };
  }
  return {
    mode: options.trustedTypes ?? 'auto',
    name: options.trustedTypesPolicyName ?? options.trustedTypesPolicy ?? 'lifecycle-kit',
    logger: options.logger,
    clearOnDispose: options.clearOnDispose !== false,
    lc: options.lc ?? options._lc ?? null,
  };
}

function resolveOptions(scope, options) {
  const resolved = options
    ? normalizeOptions(options)
    : scope?._lc?.options
      ? normalizeOptions(scope._lc.options)
      : normalizeOptions({});
  if (!resolved.lc) resolved.lc = scope?._lc ?? null;
  return resolved;
}

function getPolicy(options, explicitLc) {
  const { mode, name, logger, lc } = normalizeOptions(options);
  const cache = policyCacheFor(explicitLc ?? lc);
  if (mode === false || mode === 'off' || mode === 'false') return null;
  if (typeof window === 'undefined' || !window.trustedTypes) {
    if (mode === 'strict') throw new Error('Trusted Types 不可用（strict 模式）');
    return null;
  }
  if (typeof window.trustedTypes.createPolicy !== 'function') {
    if (mode === 'strict') throw new Error('Trusted Types createPolicy 不可用（strict 模式）');
    return null;
  }
  const cached = cache.get(name);
  if (cached !== undefined) return cached;
  try {
    const policy = window.trustedTypes.createPolicy(name, {
      createHTML: (s) => sanitizeHTML(s),
      createScriptURL: (s) => sanitizeScriptURL(s),
    });
    cache.set(name, policy);
    return policy;
  } catch (err) {
    cache.set(name, null);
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
 * 安全写入 HTML：先按白名单净化，再经 Trusted Types policy 转换。
 * 无原生 Trusted Types 时仍执行白名单净化（非纯正则），需配合 CSP 使用。
 * @param {object} scope Scope
 * @param {Element} el 元素
 * @param {string} html HTML 字符串
 * @param {object} [options] 生命周期选项，clearOnDispose:false 可保留内容
 * @returns {void}
 */
export function safeHTML(scope, el, html, options) {
  if (!el) return;
  const resolved = resolveOptions(scope, options);
  const policy = getPolicy(resolved, resolved.lc);
  // 统一两条路径且各只净化一次：policy.createHTML 内部已调用 sanitizeHTML，
  // 因此有 policy 时直接传原始 html，避免先 sanitizeHTML 再被 policy 二次解析。
  const content = policy ? policy.createHTML(html) : sanitizeHTML(html);
  el.innerHTML = content;
  if (resolved.clearOnDispose && scope && typeof scope.onCleanup === 'function') {
    scope.onCleanup(() => {
      const current = getPolicy(resolved, resolved.lc);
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
