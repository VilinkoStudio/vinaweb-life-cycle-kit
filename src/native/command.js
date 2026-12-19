// 职责：command 事件桥接

/**
 * 绑定 command 按钮点击。
 * @param {EventTarget|Document|Element} root 根节点
 * @param {object} lc 生命周期实例
 * @returns {void}
 */
export function bindCommand(root, lc) {
  if (!root) return;
  lc.scope().addEventListener(
    root,
    'click',
    (e) => {
      // command 属性按 HTML 规范只属于 button；避免误捕获任意 [command] 元素。
      const btn = e.target?.closest?.('button[command]');
      if (!btn) return;
      const commandFor =
        btn.getAttribute('commandfor') ?? btn.getAttribute('commandFor');
      const doc = btn.ownerDocument ?? (typeof document !== 'undefined' ? document : null);
      lc.run('command', {
        el: btn,
        command: btn.getAttribute('command'),
        target: commandFor && doc ? doc.getElementById(commandFor) : null,
        event: e,
        raw: e,
      });
    },
    true,
  );
}
