# Decisions log

A short, newest-first record of product and design decisions William has made, including the
decisions not to build something and the measurement that led to them. It answers "why is it like
this?" and "did we already look at that?" without reading a PR thread.

What goes here: a choice made between real options, a feature dropped or deferred (with the evidence),
a rule William set that is not already a numbered rule. What doesn't: structural decisions (they are
`D1`, `D2` and so on in `architecture.md`), UI rules (`UX-n` in `design/ux-principles.md`), and
gardener ADRs (`gardener/adr/`). Link to those instead of repeating them.

An entry is a title, what was decided, why in a sentence, its status and where the detail is.
Status is **decided**, **open** (waiting on William), or **superseded** (say by what). Don't edit
a decided entry to change history: add a new one and mark the old one superseded. Dates are the
month the decision was made.

## 2026-12

- **The charts of games zoom, and their pages' figures follow.** The progress page's trend and a
  principle's "Lessons per game" chart can show 10, 20, 50, 100 or 200 of the latest games, 50 to
  start with. The zoom changes how many games are loaded, so nothing on the page (totals, counts by
  principle, the sentence, the chart) is about other games than the chart is. It is done by
  pinching the chart, or ctrl+wheel or a trackpad's pinch, and by visible buttons too, as no
  control is a gesture alone (UX-23). Practice stays on the latest 50. It supersedes the limit of 50
  games in "Charts are by game, not by day" below, and the progress page's sentence now compares the
  newer half of the games shown with the older half, not the last 10 with the 10 before. Status:
  **decided** (William, Dec 2026). Where: UX-133, UX-124, `ProgressQuery` in
  `packages/contract/src/index.ts`, `apps/web/src/lib/chart-zoom.ts`.
  - Implementation choices, not William's decisions, so open to change: the zoom is in the page's
    URL (`?games=100`), so a reload and Back keep it, and a principle opened from a zoomed progress
    page opens at the same zoom; it isn't remembered between visits; a step in that would show the
    same games is passed over; the sentence compares halves from 8 games, as a principle's does,
    and leaves the middle one of an odd number out; the average's line stays at 10 games; and
    "Practise this lesson" is offered by the latest 50 games' lessons, read separately when the
    page is zoomed.
- **Home page: `/app/` is Home, and the new game form is at `/app/new`.** An unfinished game no
  longer opens on the board from `/app/`; Home offers "Resume game". Its one primary action is, in
  order: resume the game in progress, practise the positions due, start a new game. Under it are the
  player's focus and their last three games, once they have them; charts, openings, streaks and
  settings are not on Home. Why: there was no home page, only the board or the form at `/app/`.
  Status: **decided** (William agreed this shape and said "Build it", Dec 2026). Where: UX-132,
  `apps/web/src/components/Home.tsx`, `apps/web/src/lib/home.ts`.
  - Implementation choices, not William's decisions, so open to change: the board has its own
    address, `/app/play`, so a reload mid-game stays on it, and it leads to Home when there is no
    game; "Start a game" starts one with the remembered choices, and "Change options" opens the
    form; the form's heading is "New game", as Home now has "Learn from your own mistakes"; the
    focus needs two lessons or more, and its direction is in lessons a game, as its own page says
    it, not in points lost or by the week, which nothing measures for one principle; a drawn game
    reads "Drawn", as in Your games; and the number of positions due is
    `GET /me/practice/summary`, which counts lessons practice hasn't offered yet and writes nothing.
- **Chart marks are coloured by the game's result.** On the progress page's trend and a
  principle's "Lessons per game" chart, a win's mark is green, a loss's red and a draw's grey. It
  amends the all-muted marks of UX-124; the colours of moves and lessons keep their meanings.
  Why: the player can see whether the games they lost are the ones with more lessons or more points
  lost. Status: **decided** (William, Dec 2026). Where: UX-131, UX-124,
  `apps/web/src/components/TrendChart.tsx`, `apps/web/src/theme.css`.
  - Implementation choices, not William's decisions, so open to change: the result has its own
    tokens rather than `success` and `critical`; a win is lighter than a loss, so they differ
    without red and green; a game stopped early or still being played is a hollow mark, "No
    result"; the key always shows Won, Lost and Drawn; and the picked mark keeps its colour, with
    an ink outline.
- **Practice can be limited to one lesson from the My Progress drill-down.** William decided on 23
  Dec 2026: from a lesson's page the player can practise only the positions of that exact lesson,
  because if they have identified that they want to improve on one lesson, we should let them. This
  supersedes the "practice on one principle would cue the answer" stance in `lesson-core-design.md`
  for that entry only. Status: **decided**. Where: UX-129, `PracticeQuery` in
  `packages/contract/src/index.ts`, `GET /me/practice/next`, `Practice.tsx`, `Principle.tsx`.
  - Implementation choices, not William's decisions, so open to change: practice of one lesson
    names it, with ways back to its page and to all lessons, and keeps the move played and the
    answer hidden, as general practice does. It keeps the same schedule (a position done isn't
    offered again until it is due) and leaves out a lesson turned off, whose page links to Settings
    instead of offering practice. "Practise more positions", after a session, goes on to the
    lesson's other positions while some are due. General practice is unchanged.
- **Charts are by game, not by day.** William decided on 23 Dec 2026: a principle's "Lessons per
  game" chart and the progress page's trend give every game the same width, but had the first and
  last games' dates under their ends, so they read as a day-by-day axis, when a player may play ten
  games in a day. The ends now say "Oldest game" and "Latest game", and the picked game says its
  place among the games shown, then its date ("Game 7 of 20, 3 Dec: 2 lessons"). The lessons chart
  shows up to 50 games (up to 200 since the charts zoom, above), not 20: every game the server counts (`PROGRESS_GAMES`, now in the
  contract, so the two can't differ). The sentence above the lessons chart compares the older half
  of the games shown with the newer, so at 50 games it compares 25 with 25, a slower "now"; that is
  intended. Status: **decided**. Where: UX-124,
  `apps/web/src/components/TrendChart.tsx`, `apps/web/src/lib/trend.ts`.
- **Progress shows how the player went back in each game.** William decided on 23 Dec 2026: a
  game's average loss counts only the line it ended on, so a game won by undoing ten moves looked
  like one played cleanly. A game now counts its take-backs (`takebacks`, "Undos" on screen,
  UX-59) beside its rewinds, and keeps what the player's moves undone by either lost, added up
  with how many were judged (`undone`), so the picked game on the progress page can show "Points
  lost per move including undone moves" next to its loss. It also shows its rewinds, take-backs
  and lessons (shown during the game, and fixed). An imported game shows none of these: nothing
  was undone or taught while it was played. Games that went back have a ring round their dot on
  the chart, a shape with a key line under it ("A ring means rewinds or undos were recorded.",
  UX-128), not a second line or a colour. The 10-game headline is unchanged. Games saved before
  session state version 17 kept neither: their take-backs and the loss with undone moves are "Not
  recorded", never 0, and their rewinds are counted as before (`rewindsOf`). Status: **decided**.
  Where: `takeBack`, `rewind` in `packages/core/src/going-back.ts`, `gameLossWithUndone` in
  `packages/core/src/verdicts.ts`, `trendOf` in `apps/api/src/progress.ts`,
  `apps/web/src/components/Progress.tsx`.
- **A tap on a move's mark steps to the move.** William decided on 23 Dec 2026: in the review's
  move list a tap on a mark beside a move (a lesson's, a verdict's, a full-strength move's, a
  note's) steps to that move, as a tap on the move does; it had done nothing. The marks now sit
  inside the move's button, after the move, and are still not targets of their own. The book's
  mark stays its own button, after the move's, as it opens what the book has there. A move's name
  for screen readers is unchanged. Why: the mark is where the eye goes in the list, so it is where
  the player taps. Status: **decided**. Where: UX-120, `MoveList.tsx`.
- **A material loss with no loose piece is a lesson of its own.** William decided on 23 Dec 2026,
  after a player was told "your opponent can win material by capturing" for 12. Qd5 and took it
  to mean the queen, when the b2 pawn was what hung: the material pack's `hanging_piece` rule
  names the piece at stake ("your pawn on b2"), and fires only when a single capture wins one. The
  most valuable such piece is named, the lowest in board order on a tie, and the rule still points
  at every one. A loss that no single capture brings, only an exchange, is a new rule,
  `lost_in_exchanges`, titled "Count attackers and defenders". It names no piece and points at
  every piece of the player's that the opponent can legally capture (`capturable`). The two rules
  never both fire. It shares a switch in the Lessons settings with the diagnosed lesson of that
  title, as `hanging_piece` does with its own (UX-56). Version 2 of the pack; lessons saved before keep their text. Why: a lesson that
  names no piece leaves the player guessing, and where there is no single piece to name, saying so
  is more honest than pointing at none. What a single capture wins is asked of the capture search
  (`settled_losses`, primitives version 8), which knows pins and en passant, not of what is
  attacked, which named a queen that only a pinned pawn attacked. Status: **decided**. Where:
  `packs/material.yaml`, `docs/spec/rules.md`, `apps/web/src/lib/lesson-list.ts`.
- **`lost_in_exchanges` starts off for players who had Count attackers and defenders off.** One
  title is one switch, and turning it off meant every lesson of that title, so migration 0026 adds
  the rule to `user.disabled_lessons` wherever `count_attackers` is there, as 0025 did for
  `hanging_piece`. Without it the switch showed off while the rule still taught. Games already
  started keep the lessons they began with, as with 0025, so there is no new session state version.
  Status: **decided** (it follows from one switch a title, below). Where:
  `apps/api/drizzle/0026_lost_in_exchanges_shares_switch.sql`.
- **Whether `lost_in_exchanges` starts off for players who had `hanging_piece` off.** For now it
  doesn't: a new lesson is on (Diagnosed lessons are turned off one by one, below), so a player
  who had turned off Keep your pieces defended, but not Count attackers and defenders, gets
  lessons of the second for losses that used to be `hanging_piece`'s. Turning it off as well would
  need another migration of `user.disabled_lessons`. Status: **open** (waiting on William).
- **Think time doesn't hold the only legal move.** William decided on 18 Dec 2026: with a think
  time set, when the position at the start of the player's turn leaves them one legal move (out of
  check, a forced recapture or anything else), that move plays at once, with no held move, no count
  and no Stop waiting offer. Otherwise the wait applies as before. It sits beside
  the other moves that never wait (the first move, the opening book, a lesson's better move), and
  either exemption is enough; Stop waiting, once pressed, still lets every move play at once. The
  new-game form now says "Your first move, moves in the opening book and your only legal move play
  at once." Why: with one legal move there is nothing to choose between, so waiting costs time and
  teaches nothing. Status: **decided**. Where: UX-122, `hasOnlyMove`
  (`apps/web/src/game/think-time.ts`).
- **Think time doesn't hold a move while the game is in the opening book.** William decided on 17
  Dec 2026: with a think time set, a move made while the game is in the opening book plays at
  once, and so does the move that leaves the book; the wait starts on the next turn. In the book
  means the position on the board is in the book (`inBook`, any position on a line of the opening
  table, as for "no lessons on book moves") and the game has not left it before (`leftBook`: no
  earlier move reached a position on no line, at any move, even past the 20 the moves panel and
  the review look at, or where every named line had ended). So once the game has left the book it
  does not come back: a transposition into the book still waits. Without the book (still loading,
  or failed to load) and in a game set up from a position, moves wait as before, and a move already
  held when the book finishes loading still waits; the player's first move still never waits. Stop
  waiting isn't offered in the book, as no move there would wait. The new-game form says "Your
  first move and moves in the opening book play at once." Why: book moves are
  known moves, with nothing yet to stop and look for, so waiting on them costs time and teaches
  nothing. Status: **decided**. Where: UX-122, `inOpening` (`apps/web/src/game/think-time.ts`).
- **The game in progress names its opening from the moves.** William decided on 17 Dec 2026: the
  moves panel names the opening from both sides' moves so far, with the review's lookup, after
  every move, and the name follows the game. It replaces "Playing the Italian Game" with the
  picked opening's idea, which named only an opening the player picked and never changed; the
  idea is on the opening's page, one click away. The line is pinned above the scrolling move
  list, so the collapsed drawer on a phone shows it. Its page opens in a new tab, an exception to
  UX-112's same tab, since the point is reading while playing. "You" or "Opponent" only for an
  opening that is one side's (`openingSide`), none for one both sides play into. The variation
  decides when it is a gambit or an attack ("Sicilian Defense: Smith-Morra Gambit" is White's),
  otherwise the family (a defence or Black system is Black's, an attack White's). A gambit is the
  side's that offered it, read from the book: the side that played the last move of the line
  named after it (From's Gambit, the Rousseau Gambit and the Stafford Gambit are Black's); the
  table names Black's counterattacks, the Schliemann and the Marshall Attack in the Ruy Lopez
  like White's lines, so those are listed. A White gambit once accepted or declined is both
  sides'. After the game leaves the book the line keeps the name it had when it left, so a later
  transposition doesn't rename it, and says at which move. Nothing at all before a name is found or
  if the book fails to load: no placeholder, no room kept. Status: **decided**. Where: UX-112,
  UX-113, `MovesPanel.tsx`.
- **A move checked on the device gets the engine's choice and Explain why, like a move with a
  stored line.** William decided both on 17 Dec 2026 ("I'm happy with all your suggestions"):
  (a) in a game saved before version 12, a candidate the player has checked (`checkMove`) and
  found not costly gets the engine's-choice row, naming the engine's choice the check found with
  its line to step through, as a silent move does; found best, it stays "checked: best". What a
  check finds is still never saved. (b) Old saves get Explain why on a checked move: the client
  sends the line its check found with the request, which the server cannot verify, as it cannot
  verify `bestLines` (D4), and the allowance bounds the cost of faking it; an unchecked candidate
  gets none. Why: the check has just found the line, so the player who asked for it can see it
  and ask about it. Status: **decided** (William, 17 Dec 2026); (a) is built, (b) is built in the
  Explain-why PR. It supersedes the entry below's "a check's line is found on the device and not
  saved, so its moves get no Explain why". Where: UX-117, UX-127, architecture §5.4.
- **Every one of the player's moves, once selected, shows the engine's choice (or that it was that
  choice) and can be explained on request.** In the review, selecting one of the player's own moves
  (never the opponent's) shows, under the move table: for a best move, "best: the engine's own
  choice" as now; for any other move with a stored line, the engine's choice and a button that steps
  through the engine's line. A silent move gets no figure and no verdict; a costly move keeps its
  comparison and figure; a lesson's move keeps "See its lesson" and gains the engine's choice. Every
  such move also has an "Explain why" button: the coach's text on what the engine's move pursued,
  and how it differs from the move played (for a silent move the two may be equal in value; for a
  best move, why it was best). One press per move, stored, so reopening it asks the model nothing.
  The server builds the facts from the saved `bestLines` line with chess.js (captures, checks,
  settled material, hanging pieces, motifs through `judgeLine` and `winFacts`), and drops any text
  that names a square or a SAN move not in those facts or not legal there: no text beats a wrong
  text. The text says what the engine's line does, never more than the line shows. A game saved
  before version 12 has no stored line, and a check's line is found on the device and not saved, so
  its moves get no Explain why. It is planned instead of stage 4 of the engine review (LLM wording
  of a checked reason, architecture §5.4). Why: a player who has opened a move wants to know what
  the engine wanted and why. Status: **decided** (William, 17 Dec 2026), not built yet. Where:
  UX-127, architecture §5.4 (Explain why) and D18. Its "a check's line ... so its moves get no
  Explain why" is **superseded** by "A move checked on the device gets the engine's choice and
  Explain why" (17 Dec 2026, above).
- **What earlier rules meant, now that a move can be explained (clarifications, not
  supersessions).** (1) D18: the server still runs no engine. Only the prompt rule that kept the
  better move out of the coach's text changes, for Explain why: the engine's choice it names is the
  saved `bestLines` move, which the client worked out and the server cannot check (D4). (2) UX-104,
  UX-118 and "Reasons for costly moves without a lesson: not built" (below) meant: don't offer a
  reason the player did not ask for. An explanation the player asks for, on a move they opened, is
  allowed; unprompted, there is still none. (3) UX-116's "silent" means: don't draw attention to an
  imperfect move the player is not looking at, so no mark, label or anything unprompted. Once the
  player has selected it, the panel may name the engine's choice and offer Explain why. William:
  "Don't draw the user's attention to an imperfect move when they're not looking at it. But if
  they're already inspecting it, 'This was the best move and here's why' is relevant." (4) UX-117
  gave a best move "no line and no claim of why"; it now has Explain why on request, and still no
  figure. Why: the player opened the move, so the information is wanted; marks the player did not
  ask for stay silent. Status: **decided** (William, 17 Dec 2026). Where: UX-127, D18.
- **Diagnosed lessons are turned off one by one too, in one list with the rules' lessons.** The
  Lessons settings list every lesson the app teaches: the concepts diagnosis names
  (`CONCEPT_FAMILIES`) under a heading for their family (Material, Tactics, Threats, King safety,
  Time, Pawns, Pieces, Trades and endgames), each by the title its lessons have and a line on when
  it comes up, with the rules' lessons beside the family they belong to; the opening's rules have
  no family, so keep their Opening heading, beside Time. Diagnosis's `hanging_piece` and the
  material pack's rule of that name have the same title, so they are one switch, on only while
  both teach: either one off shows it off, and turning it on turns both on. A switch shows how many lessons the recent games had, as the rules' did. A
  concept turned off is dropped from those the claims support (`chooseConcepts`), main and
  secondary, so the next one teaches the move; when the claims support some and all are off, the
  move gets no diagnosed lesson (`diagnose` returns null, so no lesson is ever made with a concept
  the player turned off), and a rule may still teach it, shown on its own. A move whose claims
  support no concept is taught as before, by its kind of mistake. One setting, not two: the
  player's lessons turned off are one list of ids, a concept's (`fork`) or a rule's full id
  (`chess-teacher/opening/early_queen`), which never collide (a concept's has no `/`). It is
  `disabledRules` renamed through every layer (`user.disabled_lessons`, migration 0025, which
  renames the column and so keeps every rule turned off, and adds `hanging_piece` where the
  material pack's `hanging_piece` rule was off: a #225 choice to switch Keep your pieces defended
  off now turns the diagnosed lesson of that title off as well, which is what it meant; games
  already started keep what they began with; `PlayerSettings.disabledLessons` and
  `LESSON_IDS` in the contract; `TeachingConfig.disabledLessons`, session state version 16, whose
  upgrade keeps a version 15 game's rules off), not a parallel `disabledConcepts`. Why: a concept
  and a rule are both a lesson to the player, one list is what the settings show, and a second
  field would double every layer (column, schema, config, upgrade, practice filter) for no gain.
  Disabled ids, not enabled, so a new lesson is on; an id the app no longer has is left out when
  read. Imports, practice and `/me`'s `hasLessons` honour it as they did for rules (practice by
  the lesson's own concept); progress and reviews are unchanged. The coach's note never brings back
  a concept the game had off: it chooses only from the concepts the game's
  `config.disabledLessons` leaves (the answer's schema and the prompt's list, for a lesson's
  explanation and a game's), and the web ignores a concept the coach chose before that, showing
  the lesson's own (the principle page gets each game's `disabledLessons` for this). Why: William: "even
  if there are if chains, I don't see how we can't simply ignore a lesson in that chain." Status:
  **decided**. Where: `docs/spec/rules.md` (How the app runs rules),
  `apps/web/src/lib/lesson-list.ts`, `packages/core/src/concepts.ts`, `apps/api/src/explain.ts`.
- **Lessons are turned off one by one, not by pack.** The Lessons settings list each lesson a rule
  gives, by its own title and a line on when it comes up, with a switch each, under a heading for
  its kind (Material, Pieces, Opening); there is no switch for a whole kind. The server keeps the
  rules turned off (`user.disabled_rules`, so a new rule is on) and copies them into each game when
  it starts (`TeachingConfig.disabledRules`, session state version 15). A player who had turned off
  a pack has every rule that pack had turned off instead (migration 0024; older saved games
  likewise, `RULES_BY_PACK_V14`), so no choice is lost; a rule the app no longer has is left out
  when they are read. Imports, practice, progress and reviews behave as they did per pack, per
  rule. Why: William wants to turn off a single lesson without losing the rest of its kind.
  Status: **superseded** by "Diagnosed lessons are turned off one by one too" (above). Where:
  `docs/spec/rules.md` (How the app runs rules), `apps/web/src/lib/lesson-rules.ts` (removed).
- **Follow-ups to move verdicts shipped in one PR (William's call), as three commits.** An exception
  to one change per PR, so each can be reverted alone: (1) on a narrow screen (below the `wide`
  breakpoint) the balance graph's value line keeps two lines' room, and the review's board leaves
  room for it (`--narrow` in `GameLayout`), so selecting a move no longer moves the phone's review
  drawer; (2) a closed `Disclosure` is as tall as its row and rule, as its skeleton, since the
  panel's padding is on a div inside it, not on the panel React Aria keeps in the layout closed
  (`hidden="until-found"`); (3) Stop interrupts the engine's search: the task's `AbortSignal`
  reaches `UciEngine.analyse`, which sends UCI `stop` only while a search runs, waits for its
  `bestmove` and rejects with `AnalysisCancelled`, so the next search's answer is its own. It
  covers Check it, Extend the lines and, through `analyseGame`, stopping an import. The UX-27 known
  gap for the balance line is removed. Revert one commit by also editing this entry. Why: each was
  a known flaw of the verdicts work, small enough to review together. Status: **decided**. Where:
  `BalanceGraph.tsx`, `ui/Disclosure.tsx`, `packages/engine/src/uci-engine.ts`,
  `apps/web/src/lib/analysis-tasks.ts`, architecture §5.4.
- **Lessons are enabled per player, per pack, snapshotted at game start; signed-out get all.** A
  signed-in player turns the material, piece and opening lessons on or off on the Lessons page of
  the settings; the server keeps the packs turned off (so a new pack is on) and copies them into
  each game when it starts, so a change never alters a game in progress, a save included. An
  import is analysed with the packs turned off when it runs, and keeps them. Practice hides a
  turned off pack's lessons until it is on again; progress and reviews keep every lesson already
  had. Signed out, every pack is on, and nothing is carried over on sign-in. Status:
  **superseded** by "Lessons are turned off one by one, not by pack" (above). Where:
  `docs/spec/rules.md` (How the app runs rules).
- **Settings are one page of areas, and the instance's settings are one of them.** The account
  menu has a single Settings item; the settings' nav lists Lessons to everyone and Instance to
  the admin alone (`/settings/instance`, formerly `/settings`). Status: **decided**. Where:
  D21, `apps/web/src/components/Settings.tsx` (`SETTINGS_AREAS`).
- **A lesson shows the size of its swing.** A lesson shows the winning
  chances after the player's move and with the better move, and the points lost, from the lesson's
  own deeper (depth 16) figures, the same ones its coach's note is given. Only in the live reveal: a lesson opened from the review shows no swing. Nothing under 10 points or for a
  pack's rule. The figure is not a reason, so UX-118 stands. Why: players asked to see how big the
  swing was. Status: **decided**. Where: UX-125.
- **Debug sheet is operator-only (DEBUG_USER_IDS), not admin; prompts/raw replies captured only for
  allowlisted users.** A "Debug" item in the account menu opens a full-height sheet over the game,
  in progress or past: its lessons (mistake, concept, claims) and its calls to the coach's model
  (kind, status, error, model, tokens, time, prompt and raw reply), each copied on its own or all
  at once, to paste to an assistant. Who may see it is the server's `DEBUG_USER_IDS`
  (comma-separated user ids), checked on every request (403 for anyone else), and `canDebug` in
  `/me` only hides the item. Every call, rejected, refused, malformed and cut off ones included, is
  kept in `llm_calls` for those users only, for 30 days: never shown after that, and deleted when
  the next call is kept or a debug sheet is opened. Why: a self-hosted instance's admin is just
  its owner, not someone diagnosing the coach; and keeping nothing for anyone else costs no storage
  and keeps no other player's prompts. The sheet's entries are an English transcript, like the
  prompts they quote; its controls are in the catalogue. Status: **decided**. Where:
  `apps/api/src/debug-routes.ts`, `apps/api/src/llm-calls.ts`, `apps/web/src/components/DebugSheet.tsx`.
- **Progress over time: average move loss per game, and lessons per game on each principle.** The
  progress page's trend is each finished standard game's average loss per move, in points of
  winning chances by the move verdicts (a best move loses nothing, a move the save can't judge is
  left out), for games saved with best lines (version 12 on) only: older games are left out, not
  analysed again. A principle's page counts its lessons in each game, 0 included, for games of any
  version. No win rate or rating estimate, no chart library, and practice history over time is
  deferred. Status: **decided**. Where: `gameLoss` in `packages/core/src/verdicts.ts`,
  `GET /api/me/progress` and `/api/me/progress/:source/:id` (architecture §7).
- **The new game form shows Play as and Opponent rating; the rest is under "More options".**
  Opening, think time, "Punish me for my mistakes" and "Warn me when my opponent spots a weakness"
  sit in a section closed by default, on every visit (whether it is open is never saved). Closed,
  its button names only the options that differ from their defaults, the costly ones first ("More
  options · Warnings off · Italian Game · 10s think time"). The opening is not a core control. An
  exception to UX-6 (truncation for secondary metadata only): the button's line is cut with an
  ellipsis where it doesn't fit, with the full text in its title, and "Test game (no progress)" or
  "Warnings off" comes first so a narrow phone still shows it. Why: a new player needs two choices
  to start a game, and a changed option still shows without opening the section. Status:
  **decided** (Will, 15 Dec 2026); on 16 Dec 2026 the section was put in a bordered box, so its
  contents are tied to it. Where: `apps/web/src/components/NewGame.tsx`,
  `apps/web/src/game/more-options.ts`.
- **Lesson reveal no longer asks the player to find the causing move; Will always asked to be
  told.** A revealed lesson goes straight to the move that caused it (named under the headline,
  with how many moves ago) and the lesson. Gone: picking from "Your recent moves", wrong guesses
  ruled out with "Not that one." and hints, three wrong guesses showing the answer, "Show me the
  answer", and the progress page's "found it yourself" count. Why: William never once used the
  guessing and always pressed the button to be told, so the step only delayed the lesson. A lesson
  now records only that it was revealed during the game; games saved during the search open on
  the lesson. Status: **decided**. Where: session state version 14 (`packages/core/src/saved.ts`),
  `Reveal.tsx`, D5 in `architecture.md`.
- **Reasons for costly moves without a lesson (move verdicts stage 3): not built.** Costly moves
  with no lesson are the ones diagnosis refused, and there are very few: in 30 real games (rated 800
  to 1600, 2,564 plies, depth 12) 6 of 135 costly moves had no lesson, and 3 of those 6 had a fact
  the engine's stored line proves (it wins a pawn or more); the other 3 had none. Where no fact
  applies the panel stays silent: "no single cause found" would be useless information (William).
  A costly move's "why" stays in its lesson. UX-118 is unchanged, and no on-request diagnosis was
  built. Status: **decided** (William chose to stop, Dec 2026). Where: the spike
  `tools/sim/src/reason-coverage.ts` was not kept; the numbers above are the record.
- **Marks in the move table, detail under it, replace the separate "Your moves" list.** The
  verdict is a mark on each of the player's moves (a star for the engine's own choice, an arrow
  pointing down for a costly move) and the selected move's detail shows in a panel under the table.
  Why: the list duplicated the move table and made the player match two lists. Status:
  **decided**, supersedes the list built in #202 and #204. Where: #208, UX-115 to UX-121.
- **Icons hint at what they mean.** A mark uses a pictogram that suggests its meaning where one
  exists (star, arrow down, graduation cap for a lesson, crossed swords for the move that punished
  it, lightning bolt for full strength, speech bubble for a coach's note), still never colour alone.
  Status: **decided**. Where: UX-123, #208.
- **A coach's note on a move quotes the verdict's figures, and is never written for a move that was
  the engine's own choice.** One move has one number. Notes are still picked from the saved
  scores alone, so old saves keep working. Why: two figures for one move confuse, and a note saying
  winning chances fell on a move the list calls best contradicts the list. Status: **decided**.
  Where: #207, D18, UX-117.
- **Opponent moves carry no verdict mark, the star stays on the player's own moves.** Only marks
  about how the opponent played (full strength) or a lesson appear on its moves. Status: **decided**.
  Where: UX-115.
- **Old saves (saved before best lines were kept) are ranked from their saved scores alone, and a
  move is searched only when the player asks.** Never a whole-game analysis, and the results are
  worked out again each time, not saved. Why: no wait, no schema change. Cost: about two thirds of
  the costly moves a new save would show, measured on synthetic games. Status: **decided**. Where:
  #204, architecture 5.4.
- **A game in which every move is silent lists nothing.** A panel or heading with nothing in it
  would be a placeholder. Status: **decided**. Where: UX-115, #203.
- **Move verdicts: which moves are marked.** Only the player's moves. A move is costly when it
  lost 10 or more points of winning chances (one named constant, not a setting). "Best" only when the
  move played is the engine's own move, never because it scored the same. A move that is not best
  and cost under 10 points is silent: no mark, no label, no claim. Lessons win over a verdict.
  Why: the app must never be confidently wrong. Status: **decided**. Where: #201, #202, UX-115,
  UX-116.
