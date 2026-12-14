import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { secondsLeft } from "../game/think-time.ts";
import { secondsText } from "../lib/seconds.ts";
import { m } from "../paraglide/messages.js";
import { Button } from "../ui/Button.tsx";

/**
 * The seconds until a held move plays, counted down as text (UX-25: no bar to animate); `brief`,
 * the time alone. Hidden from screen readers: the status line says once when it plays, and a
 * count read out every second would talk over the game.
 */
function HeldMoveCountdown({ playsAt, brief }: { playsAt: number; brief: boolean }) {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    // Read from the clock each time, so a tab whose timers ran late still shows the right count.
    const ticker = setInterval(() => setNow(performance.now()), 250);
    return () => clearInterval(ticker);
  }, []);
  const time = secondsText(Math.max(1, secondsLeft(playsAt, now)));
  return (
    <span aria-hidden="true" className="whitespace-nowrap text-primary tabular-nums">
      {brief ? time : m.game_move_held_countdown({ time })}
    </span>
  );
}

/**
 * A status line button that goes once pressed (Cancel move, Stop waiting). Focus in it would fall
 * to the page, so `focusAfter` moves it on; not on touch, where focus would only scroll (UX-19).
 */
export function StatusLineButton({
  onPress,
  focusAfter,
  children,
}: {
  onPress: () => void;
  focusAfter: () => void;
  children: string;
}) {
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
      {/* Text beside the status, as one line: still a 44px target on touch (UX-23). */}
      <Button variant="link" onPress={onPress} className="px-2 whitespace-nowrap pointer-coarse:min-h-11">
        {children}
      </Button>
    </div>
  );
}

/**
 * A held move's count and its Cancel move, side by side in the status line, above the board: on a
 * phone the drawer can cover what is under the board, never what is above it. The count is
 * `brief` when the line holds another button too, so all of it fits on a 320px phone.
 */
export function HeldMove({
  playsAt,
  brief,
  onCancel,
  focusAfter,
}: {
  playsAt: number;
  brief: boolean;
  onCancel: () => void;
  focusAfter: () => void;
}) {
  return (
    <div className="flex items-center gap-1">
      <HeldMoveCountdown playsAt={playsAt} brief={brief} />
      {/* It goes when pressed and when the move plays. */}
      <StatusLineButton onPress={onCancel} focusAfter={focusAfter}>
        {m.game_cancel_move()}
      </StatusLineButton>
    </div>
  );
}
