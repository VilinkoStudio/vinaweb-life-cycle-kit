import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { createLifecycle } from '../src/lifecycle.js';
import { getReportQueue } from '../src/core/errors.js';
import { sanitizeHTML } from '../src/native/trusted-types.js';

function makeDOM() {
  const win = new Window({ url: 'http://localhost/' });
  globalThis.window = win;
  globalThis.document = win.document;
  globalThis.MutationObserver = win.MutationObserver;
  return win;
}

test('公共对象不暴露下划线内部属性', () => {
  const lc = createLifecycle({ autoBoot: false, ssr: true });
  assert.equal('_registry' in lc, false);
  assert.equal('_scheduler' in lc, false);
  assert.equal('_logger' in lc, false);
});

test('reset 默认保留 hook，仅 clearHooks 时清空', () => {
  const lc = createLifecycle({ autoBoot: false, ssr: true });
  let hits = 0;
  lc.on('ping', () => hits++);
  lc.reset();
  lc.runSync('ping');
  assert.equal(hits, 1);
  lc.reset({ clearHooks: true });
  lc.runSync('ping');
  assert.equal(hits, 1);
});

test('namespace 防覆盖已有全局属性且 reset 可清理', () => {
  const win = makeDOM();
  const lc = createLifecycle({ autoBoot: false, ssr: false });
  const existing = { keep: true };
  win.hostGlobal = existing;
  lc.namespace('hostGlobal', { override: true });
  assert.equal(win.hostGlobal, existing);

  lc.namespace('createdNs', { hello: 1 });
  assert.deepEqual(win.createdNs, { hello: 1 });
  lc.reset();
  assert.equal('createdNs' in win, false);
  assert.equal(win.hostGlobal, existing);
  delete win.hostGlobal;
});

test('多实例错误队列互相隔离', () => {
  const a = createLifecycle({ autoBoot: false, ssr: true });
  const b = createLifecycle({ autoBoot: false, ssr: true });
  a.on('boom', () => { throw new Error('A'); });
  b.on('boom', () => { throw new Error('B'); });
  a.runSync('boom');
  assert.equal(getReportQueue(a).length, 1);
  assert.equal(getReportQueue(b).length, 0);
  b.runSync('boom');
  assert.equal(getReportQueue(a).length, 1);
  assert.equal(getReportQueue(b).length, 1);
});

test('Trusted Types：safeHTML 净化脚本与事件属性，safeSetAttribute 拒绝危险属性', () => {
  const win = makeDOM();
  const lc = createLifecycle({ autoBoot: false, ssr: false });
  const el = win.document.createElement('div');
  const scope = lc.scope().createChild();

  lc.safeHTML(scope, el, '<p>ok</p><script>alert(1)</script><img src=x onerror=alert(2)>');
  assert.equal(el.innerHTML.includes('<script'), false);
  assert.equal(el.innerHTML.includes('onerror'), false);
  assert.equal(el.innerHTML.includes('<p>ok</p>'), true);

  assert.throws(() => lc.safeSetAttribute(scope, el, 'onclick', 'alert(1)'));
  assert.throws(() => lc.safeSetAttribute(scope, el, 'href', 'javascript:alert(1)'));
  lc.safeSetAttribute(scope, el, 'data-ok', 'yes');
  assert.equal(el.getAttribute('data-ok'), 'yes');
  scope.dispose();
});

test('sanitizeHTML 移除危险协议与可执行标签', () => {
  assert.equal(sanitizeHTML('<a href="javascript:void(0)">x</a>'), '<a href="">x</a>');
  assert.equal(sanitizeHTML('<iframe src="x"></iframe><b>hi</b>'), '<b>hi</b>');
});

test('ready 支持 async 函数并在完成后收敛 signal', async () => {
  makeDOM();
  let completed = false;
  let abortedDuringHook = null;
  let signalRef = null;
  const lc = createLifecycle({ autoBoot: false, ssr: false });
  lc.on('ready', async ({ signal }) => {
    signalRef = signal;
    await Promise.resolve();
    completed = true;
    abortedDuringHook = signal.aborted;
  });
  lc.runSync('ready');
  assert.equal(signalRef.aborted, false);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(completed, true);
  assert.equal(abortedDuringHook, false);
  assert.equal(signalRef.aborted, true);
});
