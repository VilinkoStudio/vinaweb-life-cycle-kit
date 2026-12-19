// 职责：Svelte 适配器示例

export function lifecycleAction(lc) {
  return function attach(node, props) {
    let prevProps = props;
    lc.mount(node, props);
    return {
      update(nextProps) {
        lc.update(node, prevProps, nextProps);
        prevProps = nextProps;
      },
      destroy() {
        lc.unmount(node);
      },
    };
  };
}
