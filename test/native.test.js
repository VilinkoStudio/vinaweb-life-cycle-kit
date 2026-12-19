import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'http://localhost/' });

globalThis.window = win;
globalThis.document = win.document;
globalThis.Event = win.Event;
globalThis.CustomEvent = win.CustomEvent;
globalThis.MutationObserver = win.MutationObserver;
globalThis.HTMLElement = win.HTMLElement;
globalThis.Element = win.Element;
globalThis.customElements = win.customElements;
if (win.ResizeObserver) globalThis.ResizeObserver = win.ResizeObserver;
if (win.IntersectionObserver) globalThis.IntersectionObserver = win.IntersectionObserver;

const { createLifecycle } = await import('../src/lifecycle.js');
const { bindLazy } = await import('../src/native/lazy.js');
const { ElemStatus, getState } = await import('../src/runtime/element-state.js');

const lc = createLifecycle({ autoBoot: true });

test('popover：toggle 触发 popoverOpen/popoverClose 并联动 inert', () => {
  const sibling = document.createElement('div');
  sibling.id = 'popover-sibling';
  const pop = document.createElement('div');
  pop.id = 'popover-target';
  pop.setAttribute('popover', '');
  document.body.append(sibling, pop);

  const calls = [];
  let openContext = null;
  const offOpen = lc.on('popoverOpen', (ctx) => {
    openContext = ctx;
    calls.push(`open:${ctx.el.id}`);
  });
  const offClose = lc.on('popoverClose', (ctx) => calls.push(`close:${ctx.el.id}`));
  try {
    const openEvent = new win.Event('toggle');
    Object.defineProperty(openEvent, 'newState', { value: 'open' });
    pop.dispatchEvent(openEvent);
    assert.deepEqual(calls, ['open:popover-target']);
    assert.equal(openContext.raw, openEvent);
    assert.equal(sibling.hasAttribute('inert'), true);
    assert.equal(pop.hasAttribute('inert'), false);

    const closeEvent = new win.Event('toggle');
    Object.defineProperty(closeEvent, 'newState', { value: 'closed' });
    pop.dispatchEvent(closeEvent);
    assert.deepEqual(calls, ['open:popover-target', 'close:popover-target']);
    assert.equal(sibling.hasAttribute('inert'), false);
  } finally {
    offOpen();
    offClose();
    sibling.remove();
    pop.remove();
  }
});

test('dialog：open/cancel/close 事件转换为对应 hook', () => {
  const dialog = document.createElement('dialog');
  dialog.id = 'dialog-target';
  document.body.appendChild(dialog);
  const calls = [];
  const offOpen = lc.on('dialogOpen', () => calls.push('open'));
  const offCancel = lc.on('dialogCancel', () => {
    calls.push('cancel');
    return true;
  });
  const offClose = lc.on('dialogClose', () => calls.push('close'));
  try {
    const toggleEvent = new win.Event('toggle');
    Object.defineProperty(toggleEvent, 'newState', { value: 'open' });
    dialog.dispatchEvent(toggleEvent);
    assert.deepEqual(calls, ['open']);

    const cancelEvent = new win.Event('cancel', { cancelable: true });
    dialog.dispatchEvent(cancelEvent);
    assert.equal(cancelEvent.defaultPrevented, true);
    assert.deepEqual(calls, ['open', 'cancel']);

    dialog.dispatchEvent(new win.Event('close'));
    assert.deepEqual(calls, ['open', 'cancel', 'close']);
  } finally {
    offOpen();
    offCancel();
    offClose();
    dialog.remove();
  }
});

test('command：点击 command 按钮触发 command hook 并解析 target', () => {
  const dialog = document.createElement('dialog');
  dialog.id = 'command-dialog';
  const button = document.createElement('button');
  button.setAttribute('command', 'show-modal');
  button.setAttribute('commandfor', 'command-dialog');
  document.body.append(dialog, button);
  let captured = null;
  const off = lc.on('command', (ctx) => {
    captured = ctx;
  });
  try {
    button.dispatchEvent(new win.Event('click', { bubbles: true }));
    assert.ok(captured);
    assert.equal(captured.command, 'show-modal');
    assert.equal(captured.target, dialog);
  } finally {
    off();
    button.remove();
    dialog.remove();
  }
});

test('props：同一 tick 多次赋值合并为一次 propChanged', async () => {
  const el = document.createElement('div');
  const seen = [];
  const off = lc.on('propChanged', (ctx) => {
    if (ctx.el === el) seen.push(ctx);
  });
  try {
    const proxy = lc.props(el);
    assert.equal(lc.props(el), proxy);
    proxy.checked = false;
    proxy.checked = true;
    await Promise.resolve();
    assert.equal(seen.length, 1);
    assert.equal(seen[0].prop, 'checked');
    assert.equal(seen[0].newValue, true);
  } finally {
    off();
  }
});

test('viewTransition：依次触发 before/update/after hook', async () => {
  const order = [];
  const offBefore = lc.on('beforeTransition', () => order.push('before'));
  const offUpdate = lc.on('transitionUpdate', () => order.push('update'));
  const offAfter = lc.on('afterTransition', () => order.push('after'));
  try {
    const result = await lc.viewTransition(async () => {
      order.push('fn');
      return 42;
    });
    assert.equal(result, 42);
    assert.deepEqual(order, ['before', 'fn', 'update', 'after']);
  } finally {
    offBefore();
    offUpdate();
    offAfter();
  }
});

test('declarative：data-lc-mount 绑定 window 函数（含点路径）', async () => {
  const mounted = [];
  win.testHooks = {
    initCard: (ctx) => mounted.push(ctx.el.id),
  };
  const el = document.createElement('div');
  el.id = 'declarative-card';
  el.setAttribute('data-lc-mount', 'testHooks.initCard');
  document.body.appendChild(el);
  try {
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(mounted, ['declarative-card']);
  } finally {
    el.remove();
    delete win.testHooks;
  }
});

test('trusted-types：safeHTML 写入并在 scope dispose 后清空', () => {
  const el = document.createElement('div');
  const scope = lc.scope().createChild();
  lc.safeHTML(scope, el, '<p>hi</p>');
  assert.equal(el.innerHTML, '<p>hi</p>');
  scope.dispose();
  assert.equal(el.innerHTML, '');
});

test('lazy：loading="lazy" 资源 load 后触发 resourceLoaded', () => {
  const img = document.createElement('img');
  img.setAttribute('loading', 'lazy');
  document.body.appendChild(img);
  const calls = [];
  const off = lc.on('resourceLoaded', (ctx) => {
    if (ctx.el === img) calls.push(ctx.type);
  });
  try {
    bindLazy(document, lc);
    img.dispatchEvent(new win.Event('load'));
    assert.deepEqual(calls, ['img']);
  } finally {
    off();
    img.remove();
  }
});

test('元素：async mount hook settle 后状态迁移到 READY', async () => {
  const isolated = createLifecycle({ autoBoot: false });
  const el = document.createElement('div');
  document.body.appendChild(el);
  let settled = false;
  const off = isolated.on('mount', async () => {
    await Promise.resolve();
    settled = true;
  });
  try {
    const scope = isolated.element(el, {});
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(settled, true);
    assert.equal(getState(el).status, ElemStatus.READY);
    scope.dispose();
  } finally {
    off();
    el.remove();
  }
});

test('pagehide 不销毁根 scope，bfcache pageshow 仍触发 pageRestore', () => {
  const isolated = createLifecycle({ autoBoot: true });
  const rootScope = isolated.scope();
  let restored = false;
  isolated.on('pageRestore', () => {
    restored = true;
  });
  try {
    const hideEvent = new win.Event('pagehide');
    Object.defineProperty(hideEvent, 'persisted', { value: true });
    win.dispatchEvent(hideEvent);
    assert.equal(rootScope.disposed, false);

    const showEvent = new win.Event('pageshow');
    Object.defineProperty(showEvent, 'persisted', { value: true });
    win.dispatchEvent(showEvent);
    assert.equal(restored, true);
  } finally {
    isolated.reset();
  }
});

test('事件前缀可配置，domEvents:false 时不派发事件', () => {
  const custom = createLifecycle({ autoBoot: false, eventPrefix: 'app:' });
  let seen = 0;
  const handler = () => {
    seen += 1;
  };
  document.addEventListener('app:popoverOpen', handler);
  try {
    custom.run('popoverOpen', {});
    assert.equal(seen, 1);
  } finally {
    document.removeEventListener('app:popoverOpen', handler);
  }

  const quiet = createLifecycle({ autoBoot: false, domEvents: false });
  let quietSeen = 0;
  const quietHandler = () => {
    quietSeen += 1;
  };
  document.addEventListener('lc:popoverOpen', quietHandler);
  try {
    quiet.run('popoverOpen', {});
    assert.equal(quietSeen, 0);
  } finally {
    document.removeEventListener('lc:popoverOpen', quietHandler);
  }
});
