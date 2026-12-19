// 职责：跨框架生命周期契约

/**
 * 创建跨框架契约方法。
 * @param {object} lc 生命周期实例
 * @param {object} manager 元素管理器
 * @returns {{ mount: Function, update: Function, unmount: Function }} 契约
 */
export function createContract(lc, manager) {
  return {
    async mount(el, props) {
      if (!el) return;
      manager.mountElement(el, props);
    },

    async update(el, prevProps, nextProps) {
      if (!el) return;
      manager.updateElement(el, prevProps, nextProps);
    },

    async unmount(el) {
      if (!el) return;
      manager.unmountElement(el);
    },
  };
}
