// 职责：View Transitions 桥接

/**
 * 绑定 lc.viewTransition 方法。
 * @param {object} lc 生命周期实例
 * @returns {Function} lc.viewTransition
 */
export function bindViewTransition(lc) {
  lc.viewTransition = async function viewTransition(updateFn) {
    const doc = typeof document !== 'undefined' ? document : null;
    if (!doc || typeof doc.startViewTransition !== 'function') {
      lc.run('beforeTransition', { updateFn });
      const result = await updateFn();
      lc.run('transitionUpdate', { updateFn, result });
      lc.run('afterTransition', { updateFn });
      return result;
    }

    const transition = doc.startViewTransition(async () => {
      lc.run('beforeTransition', { updateFn });
      const result = await updateFn();
      lc.run('transitionUpdate', { updateFn, result });
      return result;
    });
    await transition.finished;
    lc.run('afterTransition', { updateFn });
    return transition;
  };
  return lc.viewTransition;
}
