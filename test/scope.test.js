import test from 'node:test';
import assert from 'node:assert/strict';

import { createLifecycle } from '../src/lifecycle.js';

function makeLc(options = {}) {
  return createLifecycle({ ssr: false, autoBoot: false, ...options });
}

test('scope.setTimeout 在 dispose 后被 clearTimeout', async () => {
  const lc = makeLc();
  const scope = lc.scope();
  let called = false;
  scope.setTimeout(() => {
    called = true;
  }, 10);
  scope.dispose();
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(called, false);
  assert.equal(scope.disposed, true);
});

test('parent.dispose 会先 dispose 子 scope', () => {
  const lc = makeLc();
  const parent = lc.scope();
  const child = parent.createChild();
  let cleaned = false;
  child.onCleanup(() => {
    cleaned = true;
  });
  parent.dispose();
  assert.equal(child.disposed, true);
  assert.equal(cleaned, true);
  assert.equal(parent.disposed, true);
});

test('scope.addEventListener 使用 AbortSignal 清理监听', () => {
  const lc = makeLc();
  const scope = lc.scope();
  const target = new EventTarget();
  let count = 0;
  scope.addEventListener(target, 'ping', () => {
    count += 1;
  });
  target.dispatchEvent(new Event('ping'));
  assert.equal(count, 1);
  scope.dispose();
  target.dispatchEvent(new Event('ping'));
  assert.equal(count, 1);
});

test('cleanup 单个抛错不影响后续，并走 handleError', () => {
  const errors = [];
  const lc = makeLc({ onError: (err) => errors.push(err) });
  const scope = lc.scope();
  let second = false;
  scope.onCleanup(() => {
    throw new Error('cleanup-boom');
  });
  scope.onCleanup(() => {
    second = true;
  });
  scope.dispose();
  assert.equal(second, true);
  assert.equal(errors.length, 1);
  scope.dispose();
  assert.equal(errors.length, 1);
});

test('scope.fetch 透传 AbortSignal', async () => {
  const lc = makeLc();
  const scope = lc.scope();
  const originalFetch = globalThis.fetch;
  let seenSignal = null;
  globalThis.fetch = async (_url, options) => {
    seenSignal = options.signal;
    return { ok: true };
  };
  try {
    await scope.fetch('/api');
    assert.equal(seenSignal, scope.signal);
    assert.equal(seenSignal.aborted, false);
    scope.dispose();
    assert.equal(seenSignal.aborted, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
