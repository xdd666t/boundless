import { useRef } from "react";

export {
  MOTE_OVERLAY_RANK as OVERLAY_RANK,
  MOTE_OVERLAY_Z as OVERLAY_Z,
  trapFocusOnTabKeyDown,
  useRetainedValue,
} from "@boundless/workshop-sdk";

export function useLazyMount(open: boolean): boolean {
  const mountedRef = useRef(open);
  if (open) {
    mountedRef.current = true;
  }
  return mountedRef.current;
}
