// 职责：hook 排序

const UP_TYPES = new Set(['unmount', 'beforeLeave', 'pageUnload']);

/**
 * 根据 hook 类型决定父子方向。
 * @param {string} type hook 类型
 * @returns {'up'|'down'} 方向
 */
export function directionFor(type) {
  return UP_TYPES.has(type) ? 'up' : 'down';
}

/**
 * 排序 hook。
 * @param {Array<object>} hooks hook 列表
 * @param {string} [typeOrDirection='down'] hook 类型或 'up'/'down'
 * @returns {Array<object>} 新数组
 */
export function sortHooks(hooks, typeOrDirection = 'down') {
  const direction =
    typeOrDirection === 'up' || typeOrDirection === 'down'
      ? typeOrDirection
      : directionFor(typeOrDirection);

  const list = hooks.slice();
  const owners = new Map();
  for (const hook of list) {
    const ownerId = hook.options?.ownerId;
    if (ownerId === undefined || ownerId === null) continue;
    const group = owners.get(ownerId);
    if (group) group.push(hook);
    else owners.set(ownerId, [hook]);
  }

  const depthCache = new Map();
  function depthOf(hook, seen = new Set()) {
    if (depthCache.has(hook)) return depthCache.get(hook);
    const parentId = hook.options?.parentId;
    if (parentId === undefined || parentId === null) return 0;
    const parents = owners.get(parentId);
    if (!parents || !parents.length || seen.has(hook)) return 0;
    seen.add(hook);
    let depth = 0;
    for (const parent of parents) {
      if (parent === hook) continue;
      depth = Math.max(depth, depthOf(parent, new Set(seen)) + 1);
    }
    depthCache.set(hook, depth);
    return depth;
  }

  const indexed = list.map((hook, index) => ({ hook, index, depth: depthOf(hook) }));
  indexed.sort((a, b) => {
    const pa = a.hook.options?.priority ?? 100;
    const pb = b.hook.options?.priority ?? 100;
    if (pa !== pb) return pa - pb;
    if (a.depth !== b.depth) {
      return direction === 'up' ? b.depth - a.depth : a.depth - b.depth;
    }
    const sa = a.hook.seq ?? 0;
    const sb = b.hook.seq ?? 0;
    return sa - sb;
  });

  return indexed.map((entry) => entry.hook);
}
