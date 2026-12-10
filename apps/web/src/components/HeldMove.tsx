import { useEffect, useState } from "react";
import { secondsLeft } from "../game/think-time.ts";
import { secondsText } from "../lib/seconds.ts";
import { m } from "../paraglide/messages.js";

/**
 * The seconds until a held move plays, counted down as text (UX-25: no bar to animate). Hidden
 * from screen readers: the status line says once when it plays, and a count read out every
 * second would talk over the game.
 */
export function HeldMoveCountdown({ playsAt }: { playsAt: number }) {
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
