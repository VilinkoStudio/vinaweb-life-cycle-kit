// 职责：声明式属性解析

const SELECTOR = [
  '[data-lc-ready]',
  '[data-lc-mount]',
  '[data-lc-unmount]',
  '[data-lc-popover]',
  '[data-lc-dialog]',
  '[data-lc-command]',
  '[data-lc-lazy]',
  '[data-lc-visibility]',
  '[data-lc-before-leave]',
].join(',');

const boundByLc = new WeakMap();

const GLOBAL_DECLARATIVE_TYPES = new Set([
  'visibilityChange',
  'beforeLeave',
  'pageHide',
  'pageRestore',
]);

function getBoundSet(lc) {
  let set = boundByLc.get(lc);
  if (!set) {
    set = new WeakSet();
    boundByLc.set(lc, set);
  }
  return set;
}

/**
 * 解析全局引用。
 * @param {string} name 引用名
 * @param {object} [root] 根对象
 * @returns {*} 解析结果
 */
export function resolveRef(name, root) {
  if (typeof name !== 'string') return undefined;
  let path = name.trim();
  if (!path) return undefined;
  if (path.startsWith('window.')) path = path.slice('window.'.length);
  let current =
    root ?? (typeof window !== 'undefined' ? window : globalThis);
  for (const part of path.split('.')) {
    if (!part || current === null || current === undefined) return undefined;
    // 仅允许自有属性，避免解析出 constructor / __proto__ 等原型链成员
    if (typeof current !== 'object' && typeof current !== 'function') return undefined;
    if (!Object.prototype.hasOwnProperty.call(current, part)) return undefined;
    current = current[part];
  }
  return current;
}

function pickFunction(obj, keys) {
  if (!obj) return undefined;
  for (const key of keys) {
    if (typeof obj[key] === 'function') return obj[key];
  }
  return undefined;
}

/**
 * 解析单个元素的 data-lc-* 属性。
 * @param {Element} el 元素
 * @returns {{ hooks: Record<string, Function>, options: object }|null} 解析结果
 */
export function readDeclarativeHooks(el) {
  if (!el || typeof el.getAttribute !== 'function') return null;
  const hooks = {};

  const add = (type, fn) => {
    if (typeof fn === 'function') hooks[type] = fn;
  };

  const simple = (attr, type) => {
    const value = el.getAttribute(attr);
    if (value === null || value === '') return;
    add(type, resolveRef(value));
  };

  simple('data-lc-ready', 'ready');
  simple('data-lc-mount', 'mount');
  simple('data-lc-unmount', 'unmount');
  simple('data-lc-command', 'command');
  simple('data-lc-lazy', 'resourceLoaded');
  simple('data-lc-visibility', 'visibilityChange');
  simple('data-lc-before-leave', 'beforeLeave');

  const popoverValue = el.getAttribute('data-lc-popover');
  if (popoverValue) {
    const ref = resolveRef(popoverValue);
    if (typeof ref === 'function') {
      add('popoverOpen', ref);
    } else if (ref) {
      add('popoverOpen', pickFunction(ref, ['popoverOpen', 'open', 'show']));
      add('popoverClose', pickFunction(ref, ['popoverClose', 'close', 'hide']));
    }
  }

  const dialogValue = el.getAttribute('data-lc-dialog');
  if (dialogValue) {
    const ref = resolveRef(dialogValue);
    if (typeof ref === 'function') {
      add('dialogOpen', ref);
    } else if (ref) {
      add('dialogOpen', pickFunction(ref, ['dialogOpen', 'open', 'show']));
      add('dialogClose', pickFunction(ref, ['dialogClose', 'close', 'hide']));
      add('dialogCancel', pickFunction(ref, ['dialogCancel', 'cancel']));
    }
  }

  const options = {};
  if (el.getAttribute('data-lc-once') === 'true') options.once = true;
  const priority = el.getAttribute('data-lc-priority');
  if (priority !== null && priority !== '') {
    const parsed = Number(priority);
    if (Number.isFinite(parsed)) options.priority = parsed;
  }

  if (!Object.keys(hooks).length) {
    if (!options.once && options.priority === undefined) return null;
  }
  return { hooks, options };
}

/**
 * 扫描 root 内的声明式元素并绑定生命周期。
 * @param {Element|Document|DocumentFragment} root 根节点
 * @param {object} lc 生命周期实例
 * @returns {void}
 */
export function scanDeclarative(root, lc) {
  if (!root || typeof lc?.element !== 'function') return;
  const nodes = [];
  if (root.nodeType === 1 && typeof root.matches === 'function' && root.matches(SELECTOR)) {
    nodes.push(root);
  }
  if (typeof root.querySelectorAll === 'function') {
    root.querySelectorAll(SELECTOR).forEach((el) => nodes.push(el));
  }

  const bound = getBoundSet(lc);
  for (const el of nodes) {
    if (bound.has(el)) continue;
    const parsed = readDeclarativeHooks(el);
    if (!parsed) continue;
    bound.add(el);
    const localHooks = {};
    for (const [type, fn] of Object.entries(parsed.hooks)) {
      if (GLOBAL_DECLARATIVE_TYPES.has(type)) {
        lc.on(type, fn, parsed.options);
      } else {
        localHooks[type] = fn;
      }
    }
    if (Object.keys(localHooks).length) {
      lc.element(el, localHooks, parsed.options);
    }
  }
}

/**
 * 重置声明式绑定缓存。
 * @param {object} lc 生命周期实例
 * @returns {void}
 */
export function resetDeclarative(lc) {
  boundByLc.set(lc, new WeakSet());
}
