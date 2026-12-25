// 职责：View Transitions 桥接

/**
 * 绑定 lc.viewTransition 方法。
 * beforeTransition 为 async kind，必须 await 后再调用 updateFn，
 * 避免异步 hook 与更新函数竞态。
 *
 * 两个分支（支持/不支持 View Transitions API）均返回 updateFn 的结果，
 * 且 afterTransition 的 raw 字段统一为 updateFn 的结果；updateFn 失败时
 * 向上抛出错误、不派发 afterTransition，避免吞错。
 *
 * @param {object} lc 生命周期实例
 * @returns {Function} lc.viewTransition
 */
export function bindViewTransition(lc) {
  lc.viewTransition = async function viewTransition(updateFn) {
    const doc = typeof document !== 'undefined' ? document : null;

    async function runUpdate() {
      await lc.run('beforeTransition', { updateFn, raw: updateFn });
      const result = await updateFn();
      lc.run('transitionUpdate', { updateFn, result, raw: result });
      return result;
    }

    if (!doc || typeof doc.startViewTransition !== 'function') {
      const result = await runUpdate();
      lc.run('afterTransition', { updateFn, result, raw: result });
      return result;
    }

    let updateError = null;
    let result;
    const transition = doc.startViewTransition(async () => {
      try {
        result = await runUpdate();
        return result;
      } catch (err) {
        // 记录 updateFn / hook 的真实失败，避免 transition.finished 仍 resolve 时吞错
        updateError = err;
        throw err;
      }
    });

    let finishedError = null;
    try {
      await transition.finished;
    } catch (err) {
      finishedError = err;
    }
    // 优先抛出 updateFn 的失败；否则若动画本身失败则同样向调用方暴露
    if (updateError) throw updateError;
    if (finishedError) throw finishedError;
    lc.run('afterTransition', { updateFn, result, raw: result });
    return result;
  };
  return lc.viewTransition;
}
