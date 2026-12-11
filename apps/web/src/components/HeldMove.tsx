import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { secondsLeft } from "../game/think-time.ts";
import { secondsText } from "../lib/seconds.ts";
import { m } from "../paraglide/messages.js";
import { Button } from "../ui/Button.tsx";

/**
 * The seconds until a held move plays, counted down as text (UX-25: no bar to animate). Hidden
 * from screen readers: the status line says once when it plays, and a count read out every
 * second would talk over the game.
 */
function HeldMoveCountdown({ playsAt }: { playsAt: number }) {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    // Read from the clock each time, so a tab whose timers ran late still shows the right count.
    const ticker = setInterval(() => setNow(performance.now()), 250);
    return () => clearInterval(ticker);
  }, []);
  return (
    <span aria-hidden="true" className="text-primary tabular-nums">
      {m.game_move_held_countdown({ time: secondsText(Math.max(1, secondsLeft(playsAt, now))) })}
    </span>
  );
}

/**
 * Cancel move, shown while a move is held. It goes when pressed and when the move plays, and focus
 * in it would fall to the page, so `focusAfter` puts it where the player goes on. Not on touch,
 * where focus would only scroll (UX-19).
 */
function CancelHeldMove({ onCancel, focusAfter }: { onCancel: () => void; focusAfter: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const latest = useRef(focusAfter);
  useLayoutEffect(() => {
    latest.current = focusAfter;
  });
  useLayoutEffect(() => {
    const el = box.current;
    // A layout effect's cleanup runs before the button leaves the page, while it still has focus.
    return () => {
      if (matchMedia("(pointer: coarse)").matches) return;
      if (el?.contains(el.ownerDocument.activeElement)) latest.current();
    };
  }, []);
  return (
    <div ref={box} className="contents">
      {/* Text beside the count, as one line: still a 44px target on touch (UX-23). */}
      <Button variant="link" onPress={onCancel} className="px-2 pointer-coarse:min-h-11">
        {m.game_cancel_move()}
      </Button>
    </div>
  );
}

/**
 * A held move's count and its Cancel move, side by side in the status line, above the board: on a
 * phone the drawer can cover what is under the board, never what is above it.
 */
export function HeldMove({
  playsAt,
  onCancel,
  focusAfter,
}: {
  playsAt: number;
  onCancel: () => void;
  focusAfter: () => void;
}) {
  return (
    <div className="flex items-center gap-1">
      <HeldMoveCountdown playsAt={playsAt} />
      <CancelHeldMove onCancel={onCancel} focusAfter={focusAfter} />
    </div>
  );
}
