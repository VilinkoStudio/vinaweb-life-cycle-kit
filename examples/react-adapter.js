// 职责：React 适配器示例

import { useEffect, useRef } from 'react';

export function useLifecycle(lc, props) {
  const elRef = useRef(null);
  const propsRef = useRef(props);

  useEffect(() => {
    const el = elRef.current;
    if (!el) return undefined;
    lc.mount(el, propsRef.current);
    return () => {
      lc.unmount(el);
    };
  }, [lc]);

  useEffect(() => {
    const el = elRef.current;
    if (!el) return;
    const prevProps = propsRef.current;
    if (prevProps === props) return;
    propsRef.current = props;
    lc.update(el, prevProps, props);
  }, [props]);

  return elRef;
}
