// 职责：任务调度

const TYPE_MAP = {
  'user-blocking': 'taskUserBlocking',
  'user-visible': 'taskUserVisible',
  background: 'taskBackground',
};

function abortError(reason) {
  const message = 'The operation was aborted.';
  if (typeof DOMException === 'function') return new DOMException(message, 'AbortError');
  const err = new Error(message);
  err.name = 'AbortError';
  if (reason !== undefined) err.reason = reason;
  return err;
}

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
  const controller = new AbortController();
  lc.scope().onCleanup(() => controller.abort());
  const signal = controller.signal;

  if (scheduler && typeof scheduler.postTask === 'function') {
    return scheduler.postTask(
      (arg) => {
        lc.run(type, { arg, priority, raw: arg });
        return fn(arg);
      },
      { priority, signal },
    );
  }

  // 回退实现与原生 scheduler.postTask 语义对齐：尊重 signal、使用宏任务而非微任务
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(abortError(signal.reason));
      return;
    }
    let settled = false;
    let cancel = () => {};
    const cleanup = () => signal.removeEventListener('abort', onAbort);
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cancel();
      cleanup();
      reject(abortError(signal.reason));
    };
    const run = () => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        lc.run(type, { priority, raw: undefined });
        Promise.resolve(fn()).then(resolve, reject);
      } catch (err) {
        reject(err);
      }
    };
    if (priority === 'background' && typeof globalThis.requestIdleCallback === 'function') {
      const id = globalThis.requestIdleCallback(run, { timeout: 100 });
      cancel = () => {
        if (typeof globalThis.cancelIdleCallback === 'function') globalThis.cancelIdleCallback(id);
      };
    } else {
      const id = globalThis.setTimeout(run, 0);
      cancel = () => globalThis.clearTimeout(id);
    }
    signal.addEventListener('abort', onAbort, { once: true });
  });
}
