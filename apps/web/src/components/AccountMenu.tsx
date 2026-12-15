import type { MeResponse } from "@chess-teacher/contract";
import { authClient } from "../api/client.ts";
import { hrefOf } from "../lib/router.ts";
import type { Theme } from "../lib/theme.ts";
import { useTheme } from "../lib/useTheme.ts";
import { m } from "../paraglide/messages.js";
import { Button } from "../ui/Button.tsx";
import { Menu, MenuItem, MenuRadioSection, MenuSection, MenuSectionTitle, MenuTrigger } from "../ui/Menu.tsx";

/**
 * The header's account button: practice, the theme, past games, progress, the instance's
 * settings (for its admin), the game's debug sheet (for an operator on DEBUG_USER_IDS), licences
 * and signing out, last.
 */
export function AccountMenu({
  userName,
  me,
  onDebug,
}: {
  userName: string;
  me: MeResponse | null;
  /** Opens the debug sheet of the game on screen; null when no game is. */
  onDebug: (() => void) | null;
}) {
  const [theme, setTheme] = useTheme();
  const themes: { value: Theme; label: string }[] = [
    { value: "system", label: m.account_theme_system() },
    { value: "light", label: m.account_theme_light() },
    { value: "dark", label: m.account_theme_dark() },
  ];
  return (
    <MenuTrigger>
      <Button variant="primary" shape="circle" aria-label={m.account_menu()}>
        {userName.slice(0, 1).toUpperCase() || "?"}
      </Button>
      <Menu label={m.account_menu()}>
        {/* Hidden, not disabled, until there is something to practise (UX-54). */}
        {me?.hasLessons && (
          <MenuSection header={<MenuSectionTitle>{m.account_section_play()}</MenuSectionTitle>}>
            <MenuItem href={hrefOf({ page: "practice" })}>{m.account_practice()}</MenuItem>
          </MenuSection>
        )}
        {/* Applies at once, with no Save (UX-9), and is remembered on this device (UX-18). */}
        <MenuRadioSection
          header={<MenuSectionTitle>{m.account_section_theme()}</MenuSectionTitle>}
          value={theme}
          onChange={setTheme}
          options={themes}
        />
        <MenuSection
          header={
            <>
              <span className="block font-semibold">{userName}</span>
              {/* An instance with no limit has no allowance to tell. */}
              {me?.coachedGames.enabled &&
                me.coachedGames.limit !== null &&
                me.coachedGames.remaining !== null && (
                  <span className="block text-sm text-fg-muted">
                    {m.account_allowance({
                      remaining: me.coachedGames.remaining,
                      limit: me.coachedGames.limit,
                    })}
                  </span>
                )}
            </>
          }
        >
          <MenuItem href={hrefOf({ page: "games" })}>{m.account_games()}</MenuItem>
          <MenuItem href={hrefOf({ page: "progress" })}>{m.account_progress()}</MenuItem>
          {/* Only the admin has settings to change: no one else is shown the way there (UX-54). */}
          {me?.isAdmin && (
            <MenuItem href={hrefOf({ page: "settings" })}>{m.account_instance_settings()}</MenuItem>
          )}
          {/* An operator's tool: not rendered at all for anyone else (UX-54). */}
          {me?.canDebug && onDebug && <MenuItem onAction={onDebug}>{m.account_debug()}</MenuItem>}
          <MenuItem href={hrefOf({ page: "licences" })}>{m.footer_licences()}</MenuItem>
          {/* Always the last item, where people look for it. A full load of the app's home:
              nothing of this account's state stays behind. */}
          <MenuItem
            onAction={() =>
              void authClient.signOut().then(() => window.location.assign(hrefOf({ page: "play" })))
            }
          >
            {m.account_sign_out()}
          </MenuItem>
        </MenuSection>
      </Menu>
    </MenuTrigger>
  );
}
