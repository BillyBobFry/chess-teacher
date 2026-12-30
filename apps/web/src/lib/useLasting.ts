import { useEffect, useState } from "react";

/**
 * Whether `active` has been true for `ms` without a break: false again as soon as it ends, and
 * counted afresh the next time. For something that would only distract if it flashed up for a
 * moment. Pass what is going on as one boolean, so a change of its kind doesn't start the count
 * again.
 */
export function useLasting(active: boolean, ms: number): boolean {
  const [lasted, setLasted] = useState(false);
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => setLasted(true), ms);
    return () => {
      clearTimeout(timer);
      setLasted(false);
    };
  }, [active, ms]);
  // Not `lasted` alone: that is still true in the render where `active` ends.
  return active && lasted;
}
