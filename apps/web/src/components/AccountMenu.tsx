import type { MeResponse } from "@chess-teacher/contract";
import { authClient } from "../api/client.ts";
import { hrefOf } from "../lib/router.ts";
import { m } from "../paraglide/messages.js";
import { Button } from "../ui/Button.tsx";
import { Menu, MenuItem, MenuSection, MenuTrigger } from "../ui/Menu.tsx";

/** The header's account button: practice, past games, progress, licences and signing out. */
export function AccountMenu({ userName, me }: { userName: string; me: MeResponse | null }) {
  return (
    <MenuTrigger>
      <Button variant="primary" shape="circle" aria-label={m.account_menu()}>
        {userName.slice(0, 1).toUpperCase() || "?"}
      </Button>
      <Menu label={m.account_menu()}>
        {/* Hidden, not disabled, until there is something to practise (UX-54). */}
        {me?.hasLessons && (
          <MenuSection
            header={
              <span className="block text-sm font-semibold text-fg-muted">{m.account_section_play()}</span>
            }
          >
            <MenuItem href={hrefOf({ page: "practice" })}>{m.account_practice()}</MenuItem>
          </MenuSection>
        )}
        <MenuSection
          header={
            <>
              <span className="block font-semibold">{userName}</span>
              {me?.coachedGames.enabled && (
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
          <MenuItem href={hrefOf({ page: "licences" })}>{m.footer_licences()}</MenuItem>
          {/* A full load of the app's home: nothing of this account's state stays behind. */}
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
