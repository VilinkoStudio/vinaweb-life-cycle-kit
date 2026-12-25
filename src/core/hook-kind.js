// 职责：hook kind 映射（内置表只读共享，自定义定义按实例隔离）

/**
 * 内置 hook 类型 -> 执行 kind 映射。
 * @type {Record<string, 'sync' | 'deferred' | 'async'>}
 */
/** 合法的执行 kind。 */
export const VALID_HOOK_KINDS = new Set(['sync', 'deferred', 'async']);

/**
 * 规范化 kind，非法值回退到 'sync' 并返回是否合法。
 * @param {*} kind kind 值
 * @returns {{ kind: 'sync'|'deferred'|'async', valid: boolean }}
 */
export function normalizeHookKind(kind) {
  return VALID_HOOK_KINDS.has(kind)
    ? { kind, valid: true }
    : { kind: 'sync', valid: false };
}

export const HOOK_KINDS = {
  ready: 'sync',
  resourcesLoaded: 'async',
  visibilityChange: 'sync',
  pageHide: 'sync',
  pageRestore: 'sync',
  beforeLeave: 'sync',
  pageUnload: 'sync',

  popoverOpen: 'sync',
  popoverClose: 'sync',
  dialogOpen: 'sync',
  dialogClose: 'sync',
  dialogCancel: 'sync',
  dialogBackdropClick: 'sync',
  topLayerChange: 'sync',
  command: 'sync',

  attributeChanged: 'sync',
  propChanged: 'sync',
  focusIn: 'sync',
  focusOut: 'sync',
  autoFocused: 'sync',
  inertApplied: 'sync',
  inertRemoved: 'sync',
  mediaChanged: 'sync',

  resized: 'sync',
  intersected: 'sync',
  contentRender: 'sync',
  contentUnrender: 'sync',
  patchApplied: 'sync',

  create: 'deferred',
  mount: 'deferred',
  remount: 'deferred',
  unmount: 'deferred',
  update: 'deferred',
  upgraded: 'deferred',

  resourceLoaded: 'async',
  moduleLoaded: 'async',
  idle: 'sync',
  idleTimeout: 'sync',
  beforeTransition: 'async',
  transitionUpdate: 'deferred',
  afterTransition: 'deferred',

  taskUserBlocking: 'async',
  taskUserVisible: 'async',
  taskBackground: 'async',
};

/**
 * 创建实例级自定义 hook 类型表。
 * 每个 lifecycle 实例持有独立副本，defineHook 不再污染其它实例，reset 可回收。
 * @returns {{ define: Function, getKind: Function, getTimeout: Function, clear: Function }} store
 */
export function createHookKindStore() {
  const kinds = Object.create(null);
  const timeouts = Object.create(null);
  return {
    define(type, kind = 'sync', timeout) {
      if (typeof type !== 'string' || !type) return;
      const normalized = normalizeHookKind(kind);
      if (!normalized.valid) {
        console.warn(`[lifecycle-kit] 忽略非法 hook kind "${String(kind)}"（type="${type}"），回退为 "sync"`);
      }
      kinds[type] = normalized.kind;
      if (typeof timeout === 'number') timeouts[type] = timeout;
      else delete timeouts[type];
    },
    getKind(type) {
      return kinds[type] ?? HOOK_KINDS[type] ?? 'sync';
    },
    getTimeout(type) {
      return timeouts[type];
    },
    clear() {
      for (const key of Object.keys(kinds)) delete kinds[key];
      for (const key of Object.keys(timeouts)) delete timeouts[key];
    },
  };
}

/** 模块级兼容回退表；仅在未提供实例 store 的独立调用中使用。 */
export const CUSTOM_HOOK_KINDS = {};
export const CUSTOM_HOOK_TIMEOUTS = {};

/**
 * 读取 hook 的 kind。
 * @param {string} type hook 类型
 * @param {object} [store] 实例级 hook 类型表
 * @returns {'sync'|'deferred'|'async'} 执行 kind
 */
export function getHookKind(type, store) {
  if (store) return store.getKind(type);
  return CUSTOM_HOOK_KINDS[type] ?? HOOK_KINDS[type] ?? 'sync';
}

/**
 * 定义 hook 类型。
 * @param {string} type hook 类型
 * @param {'sync'|'deferred'|'async'} [kind='sync'] 执行 kind
 * @param {number} [timeout] 异步超时
 * @param {object} [store] 实例级 hook 类型表
 * @returns {void}
 */
export function defineHookKind(type, kind = 'sync', timeout, store) {
  if (store) {
    store.define(type, kind, timeout);
    return;
  }
  if (typeof type !== 'string' || !type) return;
  const normalized = normalizeHookKind(kind);
  if (!normalized.valid) {
    console.warn(`[lifecycle-kit] 忽略非法 hook kind "${String(kind)}"（type="${type}"），回退为 "sync"`);
  }
  CUSTOM_HOOK_KINDS[type] = normalized.kind;
  if (typeof timeout === 'number') CUSTOM_HOOK_TIMEOUTS[type] = timeout;
}

/**
 * 读取自定义 hook 超时。
 * @param {string} type hook 类型
 * @param {object} [store] 实例级 hook 类型表
 * @returns {number|undefined} 超时毫秒数
 */
export function getHookTimeout(type, store) {
  if (store) return store.getTimeout(type);
  return CUSTOM_HOOK_TIMEOUTS[type];
}
