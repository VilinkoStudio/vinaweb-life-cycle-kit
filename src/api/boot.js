// 职责：自动 boot

import { bindReady } from '../dom/ready.js';
import { bindVisibility } from '../dom/visibility.js';
import { bindUnload } from '../dom/unload.js';
import { bindResources } from '../dom/resources.js';
import { bindUpgrade } from '../dom/upgrade.js';
import { bindPopover } from '../native/popover.js';
import { bindDialog } from '../native/dialog.js';
import { bindCommand } from '../native/command.js';
import { bindFocus } from '../native/a11y.js';
import { bindStreaming } from '../native/streaming.js';
import { bindContentVis } from '../native/content-vis.js';
import { bindLazy } from '../native/lazy.js';
import { bindPicture } from '../native/picture.js';
import { bindViewTransition } from '../native/view-transition.js';
import { scanDeclarative, resetDeclarative } from './declarative.js';

/**
 * 创建自动 boot 控制器。
 * @param {object} lc 生命周期实例
 * @returns {{ boot: Function, reset: Function, isReadyFired: Function }} 控制器
 */
export function createBoot(lc) {
  let booted = false;
  let readyFired = false;
  let observer = null;

  function bindNative() {
    if (typeof document === 'undefined') return;
    bindPopover(document, lc);
    bindDialog(document, lc);
    bindCommand(document, lc);
    bindUnload(lc);
    bindFocus(lc);
    bindStreaming(document, lc);
    bindContentVis(document, lc);
    // bindResources 先注册捕获阶段 load 监听，保证 resourceLoaded 载荷带 url
    bindResources(document, lc);
    bindLazy(document, lc);
    bindPicture(document, lc);
    bindVisibility(lc);
    bindViewTransition(lc);
  }

  function handleReady() {
    if (readyFired) return;
    readyFired = true;
    lc.runSync('ready', { raw: document });
    if (typeof document !== 'undefined') {
      scanDeclarative(document, lc);
      bindUpgrade(document, lc);
    }
  }

  function observeDeclarative() {
    if (observer || typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
      return;
    }
    const target = document.documentElement || document;
    if (!target) return;
    observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        mutation.addedNodes.forEach((node) => {
          if (node.nodeType === 1 || node.nodeType === 11) {
            scanDeclarative(node, lc);
            bindUpgrade(node, lc);
          }
        });
      }
    });
    try {
      observer.observe(target, { childList: true, subtree: true });
    } catch {
      observer = null;
    }
  }

  function boot(root) {
    if (lc.options?.ssr || typeof document === 'undefined') return;
    if (!booted) {
      booted = true;
      bindNative();
      observeDeclarative();
      scanDeclarative(document, lc);
      if (document.readyState === 'loading') {
        bindReady(lc, handleReady);
      } else {
        handleReady();
      }
    }
    if (root !== undefined && root !== null) scanDeclarative(root, lc);
  }

  function reset() {
    booted = false;
    readyFired = false;
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    resetDeclarative(lc);
  }

  return {
    boot,
    reset,
    isReadyFired() {
      return readyFired;
    },
  };
}
