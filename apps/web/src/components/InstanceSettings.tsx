import { useQuery } from "@tanstack/react-query";
import { HttpError } from "../api/client.ts";
import { instanceSettingsQuery, meQuery } from "../api/queries.ts";
import type { Toast } from "../lib/game-actions.ts";
import { m } from "../paraglide/messages.js";
import { Alert } from "../ui/Alert.tsx";
import { Button } from "../ui/Button.tsx";
import { Skeleton, SkeletonBlock, SkeletonText } from "../ui/Skeleton.tsx";
import { AllowanceCard, SignupCard } from "./AccessSettings.tsx";
import { CoachCard } from "./CoachSettings.tsx";
import { CARD } from "./SettingsCard.tsx";

/**
 * The instance's settings, for its admin (D21), an area of the settings (`Settings.tsx`): the coach's model, the allowance and who may sign
 * up (D22), each its own form with its own Save; the sign-ups' allowlist changes at once. Anyone else is told they can't change them; the server refuses
 * them all the same.
 */
export function InstanceSettings({
  isAdmin,
  toast,
}: {
  /** Whether the user is the instance's admin; null while that isn't known. */
  isAdmin: boolean | null;
  toast: Toast;
}) {
  // With the account unread, the server, which refuses anyone but the admin, has the last word.
  const meFailed = useQuery(meQuery).isError;
  return (
    <section className="max-w-xl">
      <h1>{m.settings_title()}</h1>
      {isAdmin === null && !meFailed && <SettingsSkeleton />}
      {isAdmin === false && <p>{m.settings_forbidden()}</p>}
      {(isAdmin || (isAdmin === null && meFailed)) && <AdminSettings toast={toast} />}
    </section>
  );
}

function AdminSettings({ toast }: { toast: Toast }) {
  const { data, error, isError, isFetching, refetch } = useQuery(instanceSettingsQuery);
  // A retry in flight shows as loading, not as the error it is retrying.
  if (isError && !isFetching) {
    // The admin's account may have changed since the page knew it: the server has the last word.
    if (error instanceof HttpError && error.status === 403) return <p>{m.settings_forbidden()}</p>;
    return (
      <Alert className="mb-4">
        {m.settings_error()}{" "}
        <Button variant="link" onPress={() => void refetch()}>
          {m.games_retry()}
        </Button>
      </Alert>
    );
  }
  if (!data) return <SettingsSkeleton />;
  return (
    <>
      <p className="muted">{m.settings_intro()}</p>
      <CoachCard llm={data.llm} toast={toast} />
      <AllowanceCard coachedGames={data.coachedGames} toast={toast} />
      <SignupCard signup={data.signup} toast={toast} />
    </>
  );
}
/** The settings on their way (UX-27): the intro, and the three cards' headings and fields. */
function SettingsSkeleton() {
  return (
    <Skeleton label={m.loading()}>
      <SkeletonText className="my-4 w-3/4" />
      {[3, 2, 2].map((fields, i) => (
        <div key={i} className={CARD}>
          <SkeletonText className="w-1/3 text-xl" />
          {Array.from({ length: fields }, (_, j) => (
            <SkeletonBlock key={j} className="h-11 w-full max-w-md rounded-control" />
          ))}
          <SkeletonBlock className="h-11 w-24 rounded-control" />
        </div>
      ))}
    </Skeleton>
  );
}
