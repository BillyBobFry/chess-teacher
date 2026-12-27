import { focusPage } from "../lib/router.ts";
import { m } from "../paraglide/messages.js";
import { Alert } from "../ui/Alert.tsx";
import { Button } from "../ui/Button.tsx";

/** What went wrong with the game, or with starting one, until the player dismisses it (UX-14). */
export function ErrorAlert({
  error,
  onDismiss,
  className,
}: {
  error: string;
  onDismiss: () => void;
  /** Placement only. */
  className?: string;
}) {
  return (
    <Alert className={className}>
      {error}{" "}
      <Button
        variant="link"
        onPress={() => {
          onDismiss();
          // The button goes with the alert.
          focusPage();
        }}
      >
        {m.dismiss()}
      </Button>
    </Alert>
  );
}
