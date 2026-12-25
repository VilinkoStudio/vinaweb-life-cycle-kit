import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { createLifecycle } from '../src/lifecycle.js';
import { createPropProxy } from '../src/native/attr-proxy.js';
import { managedFetch } from '../src/scope/requests.js';
import { createRegistry } from '../src/core/hook-registry.js';
import { createScheduler } from '../src/core/scheduler.js';
import { createStateStore } from '../src/runtime/element-state.js';
import { sanitizeHTML } from '../src/native/trusted-types.js';
import { bindViewTransition } from '../src/native/view-transition.js';

const ORIGINAL = {
  window: globalThis.window,
  document: globalThis.document,
  MutationObserver: globalThis.MutationObserver,
  fetch: globalThis.fetch,
};

function makeDOM() {
  const win = new Window({ url: 'http://localhost/' });
  globalThis.window = win;
  globalThis.document = win.document;
  globalThis.MutationObserver = win.MutationObserver;
  return win;
}

test.afterEach(() => {
  for (const [key, value] of Object.entries(ORIGINAL)) {
    if (value === undefined) delete globalThis[key];
    else globalThis[key] = value;
  }
});

test('reset 后重新绑定元素：旧 hook 不再触发，无副作用重复', () => {
  makeDOM();
  const lc = createLifecycle({ autoBoot: false, ssr: false });
  const el = document.createElement('div');
  document.body.appendChild(el);
  let n1 = 0;
  let n2 = 0;
  lc.element(el, { mount() { n1++; } });
  assert.equal(n1, 1);
  lc.reset();
  lc.element(el, { mount() { n2++; } });
  assert.equal(n1, 1, '旧 hook 不应在 reset 后再次触发');
  assert.equal(n2, 1, '新 hook 应恰好触发一次');
});

test('props 代理按实例隔离：两实例对同一元素各自派发 propChanged', async () => {
  makeDOM();
  const el = document.createElement('div');
  const a = createLifecycle({ autoBoot: false, ssr: false });
  const b = createLifecycle({ autoBoot: false, ssr: false });
  const changes = { a: 0, b: 0 };
  a.on('propChanged', () => changes.a++);
  b.on('propChanged', () => changes.b++);
  const pa = createPropProxy(el, a);
  const pb = createPropProxy(el, b);
  assert.notEqual(pa, pb, '不同实例应拿到不同 Proxy');
  pa.foo = 1;
  pb.bar = 2;
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(changes.a, 1);
  assert.equal(changes.b, 1);
});

test('scope.fetch 合并调用方 signal：用户 AbortController 生效', () => {
  makeDOM();
  const lc = createLifecycle({ autoBoot: false, ssr: false });
  const scope = lc.scope();
  let captured;
  const userController = new AbortController();
  globalThis.fetch = (url, options) => {
    captured = options?.signal;
    return Promise.resolve({ ok: true });
  };
  scope.fetch('/x', { signal: userController.signal });
  assert.ok(captured, '应透传 signal');
  assert.notEqual(captured, scope.signal, '不应被 scope.signal 覆盖');
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function') {
    assert.notEqual(captured, userController.signal, '原生<any>应合并两个信号');
  }
  userController.abort();
  assert.equal(captured.aborted, true, '用户取消应传播到合并信号');
  scope.dispose();
});

test('sync hook 返回 Promise 时指标按真实耗时打点，异步失败补记 error', async () => {
  makeDOM();
  const metrics = [];
  const lc = createLifecycle({
    autoBoot: false,
    ssr: false,
    onMetric: (m) => metrics.push(m),
  });
  lc.on('slow', () => new Promise((r) => setTimeout(() => r('ok'), 30)));
  lc.on('fail', () => new Promise((_, rej) => setTimeout(() => rej(new Error('boom')), 20)));
  lc.runSync('slow');
  lc.runSync('fail');
  await new Promise((r) => setTimeout(r, 60));
  const slow = metrics.find((m) => m.hookId && m.type === 'slow');
  const fail = metrics.find((m) => m.type === 'fail');
  assert.ok(slow && slow.cost >= 20, `sync 异步指标应反映真实耗时，实际 ${slow?.cost}`);
  assert.equal(slow.status, 'complete');
  assert.ok(fail && fail.status === 'error', '异步失败应补记 error 指标');
});

test('once hook 失败后可重试，成功后不再重复', () => {
  makeDOM();
  const errors = [];
  const registry = createRegistry();
  const scheduler = createScheduler(registry, {
    ssr: true,
    onError: (err) => errors.push(err),
  });
  let attempt = 0;
  registry.add('retry', () => {
    attempt++;
    if (attempt === 1) throw new Error('first-fail');
    return 'ok';
  }, { once: true });
  scheduler.runSync('retry');
  assert.equal(errors.length, 1, '首次失败应上报');
  assert.equal(attempt, 1);
  assert.equal(scheduler.runSync('retry')[0], 'ok', '失败后应允许重试');
  assert.equal(attempt, 2);
  scheduler.runSync('retry');
  assert.equal(attempt, 2, '成功后不应再执行');
});

test('defineHook 校验非法 kind：告警并回退 sync', () => {
  makeDOM();
  const warnings = [];
  const origWarn = console.warn;
  console.warn = (...args) => warnings.push(args.join(' '));
  try {
    const lc = createLifecycle({ autoBoot: false, ssr: false });
    lc.defineHook('weird', { kind: 'sync-' });
    let ran = false;
    lc.on('weird', () => { ran = true; });
    lc.runSync('weird');
    assert.equal(ran, true);
    assert.ok(warnings.some((w) => w.includes('sync-')), '非法 kind 应有告警');
  } finally {
    console.warn = origWarn;
  }
});

test('元素状态机按实例隔离：两实例管同一元素互不干扰', () => {
  makeDOM();
  const a = createStateStore();
  const b = createStateStore();
  const el = document.createElement('div');
  assert.equal(a.transition(el, 'sync_done'), true);
  assert.equal(a.transition(el, 'async_pending'), true);
  assert.equal(b.transition(el, 'sync_done'), true, '实例 b 应有独立状态机');
  assert.equal(a.transition(el, 'ready'), true);
  assert.equal(b.getState(el).status, 'sync_done', '实例 a 的迁移不应影响实例 b');
});

test('桥接事件脱敏：detail 不含 signal/onCleanup，且带 lcId', () => {
  makeDOM();
  const events = [];
  const lc = createLifecycle({
    autoBoot: false,
    ssr: false,
    domEvents: true,
    eventPrefix: 'lc:',
  });
  document.addEventListener('lc:check', (e) => events.push(e.detail));
  lc.runSync('check', { el: undefined, signal: new AbortController().signal, onCleanup() {}, safe: 7 });
  assert.equal(events.length, 1);
  assert.equal(events[0].safe, 7);
  assert.equal('signal' in events[0], false, 'signal 不应泄露到事件 detail');
  assert.equal('onCleanup' in events[0], false, 'onCleanup 不应泄露到事件 detail');
  assert.ok(typeof events[0].lcId === 'number', 'detail 应带实例标识 lcId');
});

test('viewTransition 两分支返回类型一致且 updateFn 失败时向上抛出', async () => {
  makeDOM();
  const lc = createLifecycle({ autoBoot: false, ssr: false });
  bindViewTransition(lc);
  const result = await lc.viewTransition(async () => 42);
  assert.equal(result, 42);
  let after = 0;
  lc.on('afterTransition', () => after++);
  await assert.rejects(
    () => lc.viewTransition(async () => { throw new Error('update-fail'); }),
    /update-fail/,
  );
  assert.equal(after, 0, 'updateFn 失败时不应派发 afterTransition');
});

test('sanitizeHTML 丢弃 noembed/noframes 内容', () => {
  makeDOM();
  assert.equal(sanitizeHTML('<noembed><script>x</script></noembed>ok'), 'ok');
  assert.equal(sanitizeHTML('<noframes>evil</noframes><b>safe</b>'), '<b>safe</b>');
});
