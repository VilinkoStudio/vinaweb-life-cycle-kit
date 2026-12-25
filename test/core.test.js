import test from 'node:test';
import assert from 'node:assert/strict';

import { createLifecycle } from '../src/lifecycle.js';
import { HOOK_KINDS, getHookKind } from '../src/core/hook-kind.js';
import { createRegistry } from '../src/core/hook-registry.js';
import { createScheduler } from '../src/core/scheduler.js';

function makeLc(options = {}) {
  return createLifecycle({ ssr: false, autoBoot: false, ...options });
}

test('hook kind 映射表精确覆盖关键类型', () => {
  assert.equal(HOOK_KINDS.mount, 'deferred');
  assert.equal(HOOK_KINDS.unmount, 'deferred');
  assert.equal(HOOK_KINDS.popoverOpen, 'sync');
  assert.equal(HOOK_KINDS.resourceLoaded, 'async');
  assert.equal(getHookKind('unknown-hook'), 'sync');
});

test('sync hook：on mount 后 run 会立即调用并返回结果', () => {
  const lc = makeLc();
  const seen = [];
  const off = lc.on('mount', (ctx) => {
    seen.push(ctx.el);
    return 'ok';
  });
  const results = lc.run('mount', { el: 'el-1' });
  assert.deepEqual(seen, ['el-1']);
  assert.deepEqual(results, ['ok']);
  off();
  lc.run('mount', { el: 'el-2' });
  assert.deepEqual(seen, ['el-1']);
});

test('hook 上下文提供 AbortSignal，并在执行完成后 abort', () => {
  const lc = makeLc();
  let signal = null;
  lc.on('mount', (ctx) => {
    signal = ctx.signal;
  });
  lc.run('mount', {});
  assert.ok(signal instanceof AbortSignal);
  assert.equal(signal.aborted, true);
  assert.equal(signal.reason, 'complete');
});

test('hookTimeout 超时后 abort 上下文 signal 并上报错误', async () => {
  const errors = [];
  const lc = makeLc({
    hookTimeout: 20,
    onError: (err, payload) => errors.push(payload),
  });
  lc.defineHook('slowTask', { kind: 'async', timeout: 20 });
  let signal = null;
  lc.on('slowTask', async (ctx) => {
    signal = ctx.signal;
    await new Promise(() => {});
  });
  await lc.run('slowTask', {});
  assert.ok(signal instanceof AbortSignal);
  assert.equal(signal.aborted, true);
  assert.equal(signal.reason, 'timeout');
  assert.equal(errors.length, 1);
  assert.equal(errors[0].type, 'slowTask');
});

test('hook cleanup：正常结束与超时后都会执行 ctx.onCleanup', async () => {
  const lc = makeLc({ hookTimeout: 20 });
  const completed = [];
  lc.on('mount', (ctx) => {
    ctx.onCleanup(() => {
      completed.push(ctx.signal.aborted);
    });
  });
  lc.run('mount', {});
  assert.deepEqual(completed, [true]);

  lc.defineHook('slowCleanup', { kind: 'async', timeout: 20 });
  let timeoutCleaned = false;
  lc.on('slowCleanup', async (ctx) => {
    ctx.onCleanup(() => {
      timeoutCleaned = true;
    });
    await new Promise(() => {});
  });
  await lc.run('slowCleanup', {});
  assert.equal(timeoutCleaned, true);
});

test('deferred hook：async 函数立即返回，异步部分进入微任务', async () => {
  const lc = makeLc();
  let done = false;
  lc.on('mount', async () => {
    await Promise.resolve();
    done = true;
  });
  const results = lc.run('mount', {});
  assert.deepEqual(results, []);
  assert.equal(done, false);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(done, true);
});

test('once：二次 run 不重复调用', () => {
  const lc = makeLc();
  let count = 0;
  lc.on('mount', () => {
    count += 1;
  }, { once: true });
  lc.run('mount', {});
  lc.run('mount', {});
  assert.equal(count, 1);
});

test('错误隔离：单个 hook 抛错不影响后续 hook，并触发 onError', () => {
  const errors = [];
  const lc = makeLc({
    onError: (err, payload) => errors.push({ err, payload }),
  });
  let called = false;
  lc.on('mount', () => {
    throw new Error('boom');
  });
  lc.on('mount', () => {
    called = true;
  });
  lc.run('mount', {});
  assert.equal(called, true);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].payload.type, 'mount');
});

test('打点：emitMetric 时触发 onMetric', () => {
  const metrics = [];
  const lc = makeLc({ onMetric: (metric) => metrics.push(metric) });
  lc.on('mount', () => undefined);
  lc.run('mount', {});
  assert.equal(metrics.length, 1);
  assert.equal(metrics[0].type, 'mount');
  assert.ok(metrics[0].cost >= 0);
});

test('SSR：ready 注册立即执行，DOM hook 注册为 no-op', () => {
  const lc = createLifecycle({ ssr: true, autoBoot: false });
  let ready = false;
  let mount = false;
  lc.on('ready', () => {
    ready = true;
  });
  lc.on('mount', () => {
    mount = true;
  });
  assert.equal(ready, true);
  assert.equal(mount, false);
});

test('调度器：priority 与注册顺序决定执行顺序', () => {
  const registry = createRegistry();
  const order = [];
  registry.add('mount', () => order.push('b'), { priority: 200 });
  registry.add('mount', () => order.push('a'), { priority: 100 });
  registry.add('mount', () => order.push('c'), { priority: 100 });
  const scheduler = createScheduler(registry, { ssr: true, hookTimeout: 100 });
  scheduler.runSync('mount', {});
  assert.deepEqual(order, ['a', 'c', 'b']);
});

test('调度器：options.seq 真正参与同优先级排序，且 id 仍保持唯一自增', () => {
  const registry = createRegistry();
  const order = [];
  // 注册顺序 b -> a -> c，但用 seq 让 c 最先、a 次之、b 最后
  const idB = registry.add('mount', () => order.push('b'), { priority: 100, seq: 30 });
  const idA = registry.add('mount', () => order.push('a'), { priority: 100, seq: 20 });
  const idC = registry.add('mount', () => order.push('c'), { priority: 100, seq: 10 });
  assert.equal(idB, 1);
  assert.equal(idA, 2);
  assert.equal(idC, 3);
  const scheduler = createScheduler(registry, { ssr: true, hookTimeout: 100 });
  scheduler.runSync('mount', {});
  assert.deepEqual(order, ['c', 'a', 'b']);
  assert.equal(registry.remove('mount', idA), true);
});

test('onMetric：超时 hook 的 status 为 timeout 而非 complete', async () => {
  const metrics = [];
  const lc = makeLc({
    hookTimeout: 15,
    onMetric: (metric) => metrics.push(metric),
  });
  lc.defineHook('metricTimeout', { kind: 'async', timeout: 15 });
  lc.on('metricTimeout', () => new Promise(() => {}));
  await lc.run('metricTimeout', {});
  assert.equal(metrics.length, 1);
  assert.equal(metrics[0].status, 'timeout');
});
