import { useCallback, useState } from "react";
import type { ToastMessage } from "../ui/Toast.tsx";

let toastId = 0;

/** The toasts on screen, and `toast` to show one: it goes after 6 seconds. */
export function useToasts() {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const toast = useCallback((text: string, tone: ToastMessage["tone"] = "info") => {
    const id = ++toastId;
    setToasts((t) => [...t, { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 6000);
  }, []);

  return { toasts, toast };
}
