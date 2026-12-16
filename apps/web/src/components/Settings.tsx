import { GraduationCap, Server, type LucideIcon } from "lucide-react";
import type { ComponentType } from "react";
import type { Toast } from "../lib/game-actions.ts";
import { hrefOf, type SettingsAreaId } from "../lib/router.ts";
import { m } from "../paraglide/messages.js";
import { Button } from "../ui/Button.tsx";
import { SideNav, SideNavLink } from "../ui/SideNav.tsx";
import { InstanceSettings } from "./InstanceSettings.tsx";
import { LessonSettings } from "./LessonSettings.tsx";

/** What every area is given; each takes what it needs. */
interface SettingsAreaProps {
  /** Whether the player is the instance's admin; null while that isn't known. */
  isAdmin: boolean | null;
  toast: Toast;
}

export interface SettingsArea {
  /** Its path under `/settings` (`router.ts`). */
  id: SettingsAreaId;
  label: () => string;
  icon: LucideIcon;
  /** Listed to the instance's admin alone; the area itself says no to anyone else, as the server does. */
  adminOnly: boolean;
  component: ComponentType<SettingsAreaProps>;
}

/**
 * The settings' areas, in the nav's order; `/settings` opens the first. An area joins the
 * settings by being added here (and its id to `SETTINGS_AREA_IDS`).
 */
export const SETTINGS_AREAS: readonly SettingsArea[] = [
  {
    id: "lessons",
    label: m.settings_area_lessons,
    icon: GraduationCap,
    adminOnly: false,
    component: LessonSettings,
  },
  {
    id: "instance",
    label: m.settings_area_instance,
    icon: Server,
    adminOnly: true,
    component: InstanceSettings,
  },
];

/**
 * The settings: a nav of their areas beside the one shown (above it on a phone), each area with
 * its own heading and page. An admin-only area is listed only to the admin (UX-54).
 */
export function SettingsPage({
  area,
  isAdmin,
  toast,
  onBack,
}: SettingsAreaProps & { area: SettingsAreaId; onBack: () => void }) {
  const shown = SETTINGS_AREAS.find((a) => a.id === area) ?? SETTINGS_AREAS[0];
  const listed = SETTINGS_AREAS.filter((a) => !a.adminOnly || isAdmin === true);
  if (!shown) return null;
  const Area = shown.component;
  return (
    <div className="flex flex-col gap-6 md:grid md:grid-cols-[12rem_minmax(0,1fr)] md:items-start md:gap-8">
      <SideNav label={m.settings_nav()}>
        {listed.map((a) => (
          <SideNavLink
            key={a.id}
            href={hrefOf({ page: "settings", area: a.id })}
            isCurrent={a.id === shown.id}
            icon={a.icon}
          >
            {a.label()}
          </SideNavLink>
        ))}
      </SideNav>
      <div className="min-w-0">
        <Area isAdmin={isAdmin} toast={toast} />
        <Button onPress={onBack}>{m.back()}</Button>
      </div>
    </div>
  );
}
