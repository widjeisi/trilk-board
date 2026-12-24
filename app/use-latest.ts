import { useLayoutEffect, useRef } from "react";
// Keep the last committed handlers available to native input and network listeners.
export function useLatest<T>(value: T) {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  }, [value]);
  return ref;
}
