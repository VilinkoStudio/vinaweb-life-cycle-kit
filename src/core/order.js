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

  // 迭代式深度计算：显式栈 + 三色标记（1=访问中，2=已完成），
  // 避免长父子链递归导致栈溢出，并用 scheduled 去重消除重复入栈与 per-call Set 分配。
  // 每个节点只展开一次，整体复杂度 O(V+E)，遇环自动跳过环边。
  const depths = new Map();
  const color = new Map();
  const scheduled = new Set();

  function parentsOf(hook) {
    const parentId = hook.options?.parentId;
    if (parentId === undefined || parentId === null) return [];
    return owners.get(parentId) ?? [];
  }

  for (const root of list) {
    if (color.get(root) === 2) continue;
    scheduled.add(root);
    const stack = [{ node: root, expanded: false }];
    while (stack.length) {
      const frame = stack[stack.length - 1];
      const node = frame.node;
      if (frame.expanded) {
        let depth = 0;
        for (const parent of parentsOf(node)) {
          if (parent === node || color.get(parent) !== 2) continue;
          depth = Math.max(depth, (depths.get(parent) ?? 0) + 1);
        }
        depths.set(node, depth);
        color.set(node, 2);
        stack.pop();
        continue;
      }
      frame.expanded = true;
      color.set(node, 1);
      for (const parent of parentsOf(node)) {
        if (parent === node || scheduled.has(parent)) continue;
        // 已在栈上的节点（color === 1）为环边，跳过；scheduled 去重避免重复展开
        scheduled.add(parent);
        stack.push({ node: parent, expanded: false });
      }
    }
  }

  const indexed = list.map((hook, index) => ({ hook, index, depth: depths.get(hook) ?? 0 }));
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
