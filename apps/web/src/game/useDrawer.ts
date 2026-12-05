/** What the game's panel shows. */
export type Panel = "moves" | "lesson" | "review";

/** The drawer's state, with the panel and the turn it was last set for. */
export interface DrawerState {
  panel: Panel;
  canMove: boolean;
  expanded: boolean;
}

/**
 * On a phone the panel is a drawer over the board. A lesson or a review opens it, since it
 * needs the room; the player's move closes it, since they need the board (UX-105). Returns
 * `drawer` itself when neither has changed.
 */
export function nextDrawer(drawer: DrawerState, panel: Panel, canMove: boolean): DrawerState {
  if (drawer.panel !== panel || drawer.canMove !== canMove) {
    const expanded = drawer.panel !== panel ? panel !== "moves" : canMove ? false : drawer.expanded;
    return { panel, canMove, expanded };
  }
  return drawer;
}
