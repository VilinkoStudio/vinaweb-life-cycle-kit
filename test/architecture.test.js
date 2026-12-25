import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';
import { createLifecycle, VERSION } from '../src/lifecycle.js';
import { getHookKind } from '../src/core/hook-kind.js';
import { shouldRunOnce } from '../src/core/once.js';
import { sanitizeHTML, getTrustedTypesPolicy } from '../src/native/trusted-types.js';
import { resolveRef } from '../src/api/declarative.js';
import { getInternals } from '../src/core/internals.js';

const ORIGINAL_GLOBALS = {
  window: globalThis.window,
  document: globalThis.document,
  MutationObserver: globalThis.MutationObserver,
};

function restoreGlobals() {
  for (const [key, value] of Object.entries(ORIGINAL_GLOBALS)) {
    if (value === undefined) delete globalThis[key];
    else globalThis[key] = value;
  }
}

// 每个用例结束后还原全局 DOM，消除同文件内用例的隐式执行顺序依赖。
test.afterEach(restoreGlobals);

function makeDOM() {
  const win = new Window({ url: 'http://localhost/' });
  globalThis.window = win;
  globalThis.document = win.document;
  globalThis.MutationObserver = win.MutationObserver;
  return win;
}

test('多实例 defineHook 隔离，reset 回收自定义类型', () => {
  const a = createLifecycle({ autoBoot: false, ssr: true });
  const b = createLifecycle({ autoBoot: false, ssr: true });
  a.defineHook('foo', { kind: 'async' });
  assert.equal(getHookKind('foo', getInternals(a).hookKinds), 'async');
  assert.equal(getHookKind('foo', getInternals(b).hookKinds), 'sync');
  a.reset();
  assert.equal(getHookKind('foo', getInternals(a).hookKinds), 'sync');
});

test('多实例 once 标记不串号：同元素同 hookId 各自独立', () => {
  makeDOM();
  const el = document.createElement('div');
  const a = createLifecycle({ autoBoot: false, ssr: false });
  const b = createLifecycle({ autoBoot: false, ssr: false });
  const storeA = getInternals(a).onceStore;
  const storeB = getInternals(b).onceStore;
  assert.equal(shouldRunOnce(el, 1, storeA), true);
  assert.equal(shouldRunOnce(el, 1, storeB), true);
  assert.equal(shouldRunOnce(el, 1, storeA), false);
  assert.equal(shouldRunOnce(el, 1, storeB), false);
  a.reset();
  assert.equal(shouldRunOnce(el, 1, storeA), true);
});

test('Trusted Types policy 按实例缓存隔离', () => {
  const win = makeDOM();
  const fakePolicy = { name: 'shared' };
  let created = 0;
  win.trustedTypes = {
    createPolicy(name) {
      created++;
      return { ...fakePolicy, name, id: created };
    },
  };
  const a = createLifecycle({ autoBoot: false, ssr: false, trustedTypes: true });
  const b = createLifecycle({ autoBoot: false, ssr: false, trustedTypes: true });
  const pa = getTrustedTypesPolicy({ lc: a });
  const pb = getTrustedTypesPolicy({ lc: b });
  assert.equal(created, 2);
  assert.notEqual(pa, pb);
  assert.equal(getTrustedTypesPolicy({ lc: a }), pa);
  delete win.trustedTypes;
});

test('sanitizeHTML 白名单净化：抗标签重构、事件属性、危险协议', () => {
  makeDOM();
  const cases = [
    ['<img src=x onerror=alert(1)>', '<img src="x">'],
    ['<a href="javascript:void(0)">x</a>', '<a href="">x</a>'],
    ['<a href="java\nscript:alert(1)">x</a>', '<a href="">x</a>'],
    ['<iframe src="x"></iframe><p>ok</p>', '<p>ok</p>'],
    ['<svg onload=alert(1)><text>keep</text></svg>', 'keep'],
    ['<template><script>bad</script><b>good</b></template>', '<b>good</b>'],
  ];
  for (const [input, expected] of cases) {
    assert.equal(sanitizeHTML(input), expected, `输入: ${input}`);
  }
  // 畸形/嵌套标签重构：DOMParser 按浏览器语义解析，绝不产生可执行标记
  const mutated = sanitizeHTML('<scr<script>ipt>alert(1)</script><b>hi</b>');
  assert.ok(!/<script|onerror|javascript:/i.test(mutated));
  assert.ok(mutated.includes('<b>hi</b>'));
});

test('resolveRef 仅解析自有属性，拒绝原型链成员', () => {
  const root = { own: { fn() {} } };
  assert.equal(typeof resolveRef('own.fn', root), 'function');
  assert.equal(resolveRef('constructor', root), undefined);
  assert.equal(resolveRef('__proto__', root), undefined);
  assert.equal(resolveRef('own.toString', root), undefined);
});

test('fatal 错误不中断 hook 遍历与收敛', () => {
  makeDOM();
  const errors = [];
  const lc = createLifecycle({
    autoBoot: false,
    ssr: false,
    onError: (err, payload) => errors.push(payload),
  });
  let secondRan = false;
  lc.on('boom', () => {
    throw new Error('fatal-1');
  }, { fatal: true });
  lc.on('boom', () => {
    secondRan = true;
  });
  lc.runSync('boom');
  assert.equal(secondRan, true);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].fatal, true);
});

test('runSync 异步 hook 的事件在 Promise settle 后触发', async () => {
  makeDOM();
  const events = [];
  const lc = createLifecycle({
    autoBoot: false,
    ssr: false,
    domEvents: true,
    eventPrefix: 'lc:',
  });
  lc.on('asyncReady', () => Promise.resolve('later'));
  document.addEventListener('lc:asyncReady', () => events.push('event'));
  lc.runSync('asyncReady');
  assert.deepEqual(events, []);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(events, ['event']);
});

test('Scope.detach 与 removeChild 可用且幂等，元素可 remount', () => {
  makeDOM();
  const lc = createLifecycle({ autoBoot: false, ssr: false });
  const parent = lc.scope();
  const child = parent.createChild();
  assert.equal(typeof child.detach, 'function');
  assert.equal(typeof parent.removeChild, 'function');
  child.detach();
  child.detach();
  parent.removeChild(child);

  let mounts = 0;
  let remounts = 0;
  const el = document.createElement('div');
  document.body.appendChild(el);
  lc.element(el, { mount() { mounts++; }, remount() { remounts++; } });
  assert.equal(mounts, 1);
  lc.unmount(el);
  lc.mount(el);
  assert.equal(remounts, 1);
  lc.reset();
});

test('VERSION 与 package.json 版本一致（单一真相）', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(VERSION, pkg.version);
});
