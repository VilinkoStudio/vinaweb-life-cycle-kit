import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { createLifecycle } from '../src/lifecycle.js';
import { getReportQueue, DEFAULT_MAX_ERRORS } from '../src/core/errors.js';
import { isAsyncFunction } from '../src/core/scheduler.js';
import { sortHooks } from '../src/core/order.js';

function makeDOM() {
  const win = new Window({ url: 'http://localhost/' });
  globalThis.window = win;
  globalThis.document = win.document;
  globalThis.MutationObserver = win.MutationObserver;
  return win;
}

test('错误队列有界增长，超出上限时丢弃最旧错误', () => {
  const lc = createLifecycle({ autoBoot: false, ssr: true, maxErrors: 3 });
  for (let i = 0; i < 6; i++) {
    lc.on('err', () => {
      throw new Error(`e${i}`);
    });
  }
  lc.runSync('err');
  const q = getReportQueue(lc);
  assert.equal(q.length, 3);
  assert.deepEqual(
    q.map((item) => item.error.message),
    ['e3', 'e4', 'e5'],
  );
});

test('错误队列默认上限生效，避免无界增长', () => {
  const lc = createLifecycle({ autoBoot: false, ssr: true });
  const spy = [];
  for (let i = 0; i < DEFAULT_MAX_ERRORS + 20; i++) {
    spy.push(i);
    lc.on('err', () => {
      throw new Error('boom');
    });
  }
  lc.runSync('err');
  assert.equal(getReportQueue(lc).length, DEFAULT_MAX_ERRORS);
});

test('isAsyncFunction 静态判断不依赖源码文本，调度以运行时 Promise 为准', async () => {
  assert.equal(isAsyncFunction(async () => {}), true);
  assert.equal(isAsyncFunction(function normal() {}), false);
  assert.equal(isAsyncFunction((async () => {}).bind(null)), true);

  makeDOM();
  const lc = createLifecycle({ autoBoot: false, ssr: false });
  let settledSignal = null;
  // 模拟转译后的 async 函数：普通函数返回 Promise，静态不可识别为 async
  lc.on('ready', () => {
    return Promise.resolve().then(() => {
      settledSignal = true;
    });
  });
  lc.runSync('ready');
  assert.equal(settledSignal, null);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(settledSignal, true);
});

test('order.js 深度计算可处理长链与环而不栈溢出', () => {
  const N = 6000;
  const hooks = [];
  for (let i = 0; i < N; i++) {
    hooks.push({
      seq: i,
      fn: () => {},
      options: { ownerId: `o${i}`, parentId: i > 0 ? `o${i - 1}` : undefined },
    });
  }
  const sorted = sortHooks(hooks, 'up');
  assert.equal(sorted.length, N);
  assert.equal(sorted[0].options.ownerId, `o${N - 1}`);

  const cyclic = [
    { seq: 1, fn: () => {}, options: { ownerId: 'a', parentId: 'b' } },
    { seq: 2, fn: () => {}, options: { ownerId: 'b', parentId: 'a' } },
  ];
  assert.equal(sortHooks(cyclic, 'down').length, 2);
});

test('Scope.dispose 汇总并返回清理错误，不掩盖子资源半释放', () => {
  makeDOM();
  const errors = [];
  const lc = createLifecycle({ autoBoot: false, ssr: false, onError: (err) => errors.push(err) });
  const parent = lc.scope();
  const child = parent.createChild();
  const e1 = new Error('child-cleanup-fail');
  const e2 = new Error('parent-cleanup-fail');
  let laterRan = false;
  child.onCleanup(() => {
    throw e1;
  });
  parent.onCleanup(() => {
    throw e2;
  });
  parent.onCleanup(() => {
    laterRan = true;
  });
  const disposeErrors = parent.dispose();
  assert.deepEqual(disposeErrors, [e1, e2]);
  assert.equal(laterRan, true);
  // 子作用域错误只上报一次，不因父收集而重复上报
  assert.equal(errors.length, 2);
  assert.deepEqual(parent.dispose(), []);
});

test('postTask 回退尊重 signal，并在 dispose 后取消未执行任务', async () => {
  makeDOM();
  const savedScheduler = globalThis.scheduler;
  delete globalThis.scheduler;
  try {
    const lc = createLifecycle({ autoBoot: false, ssr: false });
    const scope = lc.scope().createChild();
    let ran = false;
    const p = scope.postTask(() => {
      ran = true;
    }, 'user-blocking');
    // user-blocking 回退为宏任务而非微任务，此处尚未执行
    assert.equal(ran, false);
    scope.dispose();
    await assert.rejects(p, (err) => err.name === 'AbortError');
    assert.equal(ran, false);

    const scope2 = lc.scope().createChild();
    const ok = await scope2.postTask(() => 'done', 'user-visible');
    assert.equal(ok, 'done');
  } finally {
    if (savedScheduler === undefined) delete globalThis.scheduler;
    else globalThis.scheduler = savedScheduler;
  }
});
