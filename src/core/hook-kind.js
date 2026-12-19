// 职责：hook kind 映射

/**
 * 内置 hook 类型 -> 执行 kind 映射。
 * @type {Record<string, 'sync' | 'deferred' | 'async'>}
 */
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
  beforeTransition: 'deferred',
  transitionUpdate: 'deferred',
  afterTransition: 'deferred',

  taskUserBlocking: 'async',
  taskUserVisible: 'async',
  taskBackground: 'async',
};

/** 用户通过 defineHook 注册的自定义 kind。 */
export const CUSTOM_HOOK_KINDS = {};

/** 用户通过 defineHook 注册的自定义超时。 */
export const CUSTOM_HOOK_TIMEOUTS = {};

/**
 * 读取 hook 的 kind。
 * @param {string} type hook 类型
 * @returns {'sync'|'deferred'|'async'} 执行 kind
 */
export function getHookKind(type) {
  return CUSTOM_HOOK_KINDS[type] ?? HOOK_KINDS[type] ?? 'sync';
}

/**
 * 定义 hook 类型。
 * @param {string} type hook 类型
 * @param {'sync'|'deferred'|'async'} [kind='sync'] 执行 kind
 * @param {number} [timeout] 异步超时
 * @returns {void}
 */
export function defineHookKind(type, kind = 'sync', timeout) {
  CUSTOM_HOOK_KINDS[type] = kind;
  if (typeof timeout === 'number') CUSTOM_HOOK_TIMEOUTS[type] = timeout;
}

/**
 * 读取自定义 hook 超时。
 * @param {string} type hook 类型
 * @returns {number|undefined} 超时毫秒数
 */
export function getHookTimeout(type) {
  return CUSTOM_HOOK_TIMEOUTS[type];
}
