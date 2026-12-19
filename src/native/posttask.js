// 职责：任务调度

const TYPE_MAP = {
  'user-blocking': 'taskUserBlocking',
  'user-visible': 'taskUserVisible',
  background: 'taskBackground',
};

/**
 * 调度异步任务。
 * @param {object} lc 生命周期实例
 * @param {Function} fn 任务
 * @param {'user-blocking'|'user-visible'|'background'} [priority='user-visible'] 优先级
 * @returns {Promise<*>} 任务结果
 */
export function postTask(lc, fn, priority = 'user-visible') {
  const type = TYPE_MAP[priority] ?? 'taskUserVisible';
  const scheduler =
    globalThis.scheduler ?? (typeof window !== 'undefined' ? window.scheduler : undefined);

  if (scheduler && typeof scheduler.postTask === 'function') {
    const controller = new AbortController();
    lc.scope().onCleanup(() => controller.abort());
    return scheduler.postTask(
      (arg) => {
        lc.run(type, { arg, priority, raw: arg });
        return fn(arg);
      },
      { priority, signal: controller.signal },
    );
  }

  const schedule =
    priority === 'user-blocking'
      ? (cb) => queueMicrotask(cb)
      : priority === 'background'
        ? (cb) => globalThis.setTimeout(cb, 0)
        : (cb) => Promise.resolve().then(cb);

  return new Promise((resolve, reject) => {
    schedule(() => {
      try {
        lc.run(type, { priority, raw: undefined });
        Promise.resolve(fn()).then(resolve, reject);
      } catch (err) {
        reject(err);
      }
    });
  });
}
