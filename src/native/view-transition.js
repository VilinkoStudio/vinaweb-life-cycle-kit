// 职责：View Transitions 桥接

/**
 * 绑定 lc.viewTransition 方法。
 * beforeTransition 为 async kind，必须 await 后再调用 updateFn，
 * 避免异步 hook 与更新函数竞态。
 *
 * @param {object} lc 生命周期实例
 * @returns {Function} lc.viewTransition
 */
export function bindViewTransition(lc) {
  lc.viewTransition = async function viewTransition(updateFn) {
    const doc = typeof document !== 'undefined' ? document : null;
    if (!doc || typeof doc.startViewTransition !== 'function') {
      await lc.run('beforeTransition', { updateFn, raw: updateFn });
      const result = await updateFn();
      lc.run('transitionUpdate', { updateFn, result, raw: result });
      lc.run('afterTransition', { updateFn, raw: updateFn });
      return result;
    }

    const transition = doc.startViewTransition(async () => {
      await lc.run('beforeTransition', { updateFn, raw: updateFn });
      const result = await updateFn();
      lc.run('transitionUpdate', { updateFn, result, raw: result });
      return result;
    });
    await transition.finished;
    lc.run('afterTransition', { updateFn, raw: transition });
    return transition;
  };
  return lc.viewTransition;
}
