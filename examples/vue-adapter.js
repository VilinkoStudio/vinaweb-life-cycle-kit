// 职责：Vue 适配器示例

import { onBeforeUnmount, onMounted, onUpdated, ref } from 'vue';

export function useLifecycle(lc, getProps) {
  const elRef = ref(null);
  let prevProps = getProps();

  onMounted(() => {
    if (elRef.value) lc.mount(elRef.value, prevProps);
  });

  onUpdated(() => {
    if (!elRef.value) return;
    const nextProps = getProps();
    if (nextProps === prevProps) return;
    lc.update(elRef.value, prevProps, nextProps);
    prevProps = nextProps;
  });

  onBeforeUnmount(() => {
    if (elRef.value) lc.unmount(elRef.value);
  });

  return elRef;
}
