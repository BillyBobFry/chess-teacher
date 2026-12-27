import { useCallback, useState } from "react";
import type { ToastMessage } from "../ui/Toast.tsx";

let toastId = 0;

/**
 * The toasts on screen, `toast` to show one, which goes after 6 seconds, and `clearToasts` to take
 * those of a kind away sooner.
 */
export function useToasts() {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const toast = useCallback(
    (text: string, tone: ToastMessage["tone"] = "info", kind?: ToastMessage["kind"]) => {
      const id = ++toastId;
      setToasts((t) => [...t, { id, text, tone, kind }]);
      setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 6000);
    },
    [],
  );

  const clearToasts = useCallback((kind: NonNullable<ToastMessage["kind"]>) => {
    setToasts((t) => t.filter((x) => x.kind !== kind));
  }, []);

  return { toasts, toast, clearToasts };
}
