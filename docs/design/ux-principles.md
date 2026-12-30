# UX principles

Cite rules by number (`UX-7`) in PRs and reviews. How these fit with the other design layers,
and the localisation setup: [`README.md`](README.md).

Numbering follows quiz-builder's `docs/design/ux-principles.md` so a rule improved in one repo
can be carried to the other by number; gaps are rules that don't apply here. Rules only this
app needs start at UX-100.

## Structure

**UX-1 One page, one purpose.** One `h1` per page. Keep heading levels consistent: the same kind
of thing gets the same level everywhere. Pick the element for the outline, the size for the
hierarchy: a panel title inside the game view can be an `h2` styled as a quiet label.

**UX-5 Progressive disclosure.** Show the essential options first. Put advanced settings behind an
expandable section. Use a stepper for complex multi-step flows.

**UX-6 Names wrap, metadata truncates.** Text the user came to read (a principle, an explanation,
a player's name) wraps; it never truncates and never sets a fixed width. Truncation is for
secondary metadata only, with the full text in `title`. Unbroken text must never set a row's
minimum width (`overflow-wrap: anywhere`).

**UX-49 A group's parts sit closer than groups do.** Wherever spacing alone ties things together,
the space inside a group is clearly smaller than the space around it. A form field's label,
control, hint and error sit close together; fields in a form sit well apart, so a label never
looks as if it belongs to the field above. The same holds for a heading and its content, and
for controls laid out in a row.

**UX-50 Give content the width it needs, not the width available.** Running text (explanations,
principles, empty states, help) is at most about 65 characters a line (`max-inline-size: 65ch`),
even when the column around it is wider. A page's content column has a maximum width. The
board takes the space it needs and the side panel has a width sized for its content; never size
a panel by a percentage of the screen.

**UX-54 Don't show what isn't built.** The UI never hints at a feature that does not work yet: no
disabled "Coming soon" buttons, placeholder tabs or teaser copy (coached-game bundles, mobile
apps, other languages before they ship). A feature appears when it does something.

**UX-126 Settings are areas under one nav.** The account menu has one Settings item. The
settings page lists its areas in a nav (`aria-current` on the one shown, marked by a rule and a
heavier weight as well as colour): a column beside the area from `md` up, a row above it on a
phone that wraps rather than scrolls sideways, each link at least 44px tall. Each area has its
own path (`/settings/<area>`, `/settings` opens the first) and its own `h1`. An area for the admin
alone is listed only to the admin (UX-54), and refuses anyone else as the server does. A new area
joins by being added to the registry (`SETTINGS_AREAS`), never as a page of its own.

## Saving and feedback

**UX-9 One save contract per page.** A page either saves every change instantly or saves
everything through one Save button. Never mix them. A game saves after every move, silently; the
player never has to think about saving it. The one exception: a page of independent cards, each a
setting with effects of its own, may give each card its own Save, said in the page's intro (the
instance settings' Coach and Allowance).

**UX-10 Update first, then sync.** Apply cheap, reversible changes to the UI immediately and sync
in the background (optimistic). If the sync fails, restore the previous value, keep what the user
typed, and say so (UX-14). Use a pending state instead when the user must wait for the result.

**UX-11 Show work within 100ms.** Any action that is not instant shows a loading indicator within
100ms: a skeleton for content (UX-27), a spinner or status text for actions (buttons, UX-12), and
status text for what the board is busy with (the engine thinking, the game loading). The words show
at once; a small looping mark (`ui/ThinkingMark`) fades in after them only once the board has been
busy for 500ms without a break, as a mark that flashes up for a short wait distracts. Going from one
busy state to the next neither hides it nor starts the count again. Drive the pending UI from the
request's own state, not a second flag set before and reset after the `await`; that copy drifts (for
example when a component unmounts mid-flight).

**UX-12 Button states.** Loading: disabled against double submission, spinner over the label with
the width unchanged, label kept as the accessible name. Disabled: visibly disabled, not just
faded, and the reason is visible nearby. Disable only an action that cannot run right now (a
request in flight, the engine still thinking, a limit reached); never disable a submit because
the form is not filled in correctly yet (UX-20). After a failed action the button is enabled
again so the user can retry, and the error appears inline (UX-14). Each view has at most one
primary button (`variant="primary"`).

**UX-13 Success is contextual.** Prefer feedback where the change happened (a tick, the new item in
the list, the board itself) over a toast. Use a toast only when there is no sensible place in
context.

**UX-14 Errors say what, why and what next.** Explain what happened in plain language, say how to
fix it, and offer a retry. Always tell the user when a request fails. Never lose a move, a game
or what the user typed on error.

**UX-15 Undo removals; confirm what cannot be undone.** Removing something still on screen happens
at once and offers Undo, with no confirmation. Throwing away something the server cannot restore
(resigning a game in progress, deleting an account) asks first in a dialog that names it, with a
danger confirm and no Undo. Never use `window.confirm`: it can't be styled, translated by us or
tested well.

**UX-16 Gate on entitlements at the entry point.** If a limit (the monthly AI explanations, later
coached games) makes something unavailable, the entry point already shows that, with the limit and
the remedy. Never let the player discover it only at the end of a flow. UI gating is presentation
only; the server check stays the authorisation boundary.

**UX-17 Empty states lead to the fix.** Say what is missing and why in one sentence, and offer the
one action that fills it as the view's primary button. Hide controls that only act on content
(sort, filter, tabs) until there is content for them to act on. So too one filter among
several: one with nothing to choose from (Opening, for a player none of whose games names an
opening) is left out, unless the page's URL has it on, when it stays so it can be cleared.

## Forms

**UX-18 Defaults and memory.** Pre-fill sensible defaults. Remember the player's choices (colour,
opponent strength) for next time. A choice made for one game only, like stopping the think-time
wait (UX-122), is not remembered: the next game starts from the saved settings.

**UX-19 Focus on open, except on touch.** Auto-focus the first input in forms and dialogs, but not on
touch devices, where the on-screen keyboard covers the page (check
`matchMedia('(pointer: coarse)')` before any programmatic `.focus()` the user did not trigger).

**UX-20 Validate on blur or submit; submit stays enabled.** Not on every keystroke unless real-time
feedback is the point. A field's hint and error sit between its label and the control. The error
replaces the hint: red text and an icon, `aria-invalid`, `aria-describedby`, specific and
actionable ("Use at least 8 characters", not "Invalid"). The submit button stays enabled while the
form is invalid: pressing it shows every error and moves focus to the first invalid field, and
nothing is sent. Show loading in the submit button while submitting (UX-12).

**UX-21 Fewer clicks.** Auto-submit single-field forms on Enter. Keyboard shortcuts for common
actions (stepping through moves with the arrow keys), shown in the UI with `<kbd>`.

**UX-55 One column, fields as wide as their input.** A form is a single column of fields, label
above each. A field's width says how much it expects; only free text is full width.

**UX-56 Pick the control by the number of options.** One choice from 2 to 4 short options: a
segmented control. From about 5 to 10: radio buttons, all visible. More: a select. A choice that
applies when the form is submitted is a checkbox; one that applies at once is a switch. Checkbox
and switch labels say what happens when on, never a negative. The exception: a switch that turns
a lesson on or off is named by the lesson's own title, whatever its wording ("Don't waste
moves"), so the setting reads as the lesson the player sees in a game. Settings group such
switches under a heading per kind of lesson. Two detectors that teach under one title share one
switch, on only while both teach.

**UX-57 Every field says what it wants.** A visible label above, in sentence case, without "my" or
"your" ("Email", not "Your email"). An optional field says so in its label ("Comment
(optional)"); required is the default and is not marked. Placeholder text never stands in for a
label or a hint.

## Interaction and motion

**UX-22 Keyboard first.** Everything works with a keyboard, the board included (UX-100). Use
semantic HTML and ARIA where HTML is not enough. Focus styles use keyboard focus only
(`data-focus-visible` on React Aria components, otherwise `:focus-visible`), never `:focus`.

**UX-23 Hit targets.** Interactive targets are at least 44 by 44px, and neighbouring targets at least
8px apart. Touch has no hover, so nothing may depend on hover to be found or understood. The one
exception: a row kebab may be hidden until row hover, focus or open menu, but is always visible on
coarse pointers; it must stay reachable by keyboard focus and screen reader at all times (hidden by
opacity, not `display: none`).

**UX-24 Repeated actions are icons.** When the same action appears on every row, use an icon-only
button with a specific accessible label ("Show lesson on move 12", not "Show"). A single action
that appears once keeps its text label. A lone icon is fine only for convention glyphs with one
plausible reading (close, previous/next, first/last, undo/redo, settings, and the "…" kebab that
opens a row's or a page's menu of actions, widely used on the web). Its label also shows as
a tooltip on hover and keyboard focus, but touch has no tooltip, so the icon alone must be enough
(UX-23).

**UX-58 Looks alike, works alike.** Things that look the same behave the same, and things that
behave differently look different. Nothing that cannot be pressed is styled like a button.

**UX-61 Text links are underlined.** A link inside text is underlined at rest, so it is never colour
alone (UX-36). Things that already look pressable need no underline.

**UX-112 A link that opens a new tab says so.** Links open in the same tab, except a page outside
the app (a source, a licence), a page opened from the middle of a choice the player would lose
by leaving (the opening picker's "Read more"), and an opening's page from the game in progress:
the game is saved after every move, but the point is to read about the opening while playing it,
with the game still there in its tab. Such a link carries the cue before it is pressed:
an icon beside its text, and "(opens in a new tab)" for screen readers, never colour alone
(UX-36). It is `rel="noopener"`, and on its own (not inside a sentence) it takes a 44px target on
touch (UX-23). One component draws it (`NewTabLink`).

**UX-8 Hover is a surface step.** Cards and rows change background one neutral step on hover
(`surface` to `surface-muted`). The border and everything else stay as at rest: no coloured hover
border, no hover shadow.

**UX-45 An open menu's trigger looks active.** While a menu is open, its trigger holds its hover look,
driven by the element's own state (`[open]`, `aria-expanded`), not a second state flag.

**UX-46 Interactive states step lighter in dark.** Hover and pressed states move one step towards the
viewer: slightly darker in light, lighter in dark, so a control never goes near-black when
touched. Every element with a hover style also has a pressed style.

**UX-25 Calm motion.** Utility chrome (forms, settings, lists, navigation) gets colour transitions
and small affordance moves only, no entrances or bounces. Name the transitioned properties, never
`transition: all`. Spend motion on the game's moments: a piece moving, the reveal, stepping through
the futures. Animate `transform` and `opacity`. Settle with `cubic-bezier(0.22, 1, 0.36, 1)` and
finish within about 0.5s (a piece move is about 180ms). Nothing loops except a loading indicator.
Motion never carries meaning alone: a move or a result is also said in text.

**UX-26 Reduced motion.** Under `prefers-reduced-motion: reduce` everything appears in its final
state: CSS animations and transitions are off, and JavaScript-driven motion (piece animation,
smooth scroll) checks `matchMedia('(prefers-reduced-motion: reduce)')` and jumps to the end. A
loading indicator may stay, in a calmer form.

**UX-27 No layout shift.** Reserve space for the board, images and dynamic content; nothing pushes
content around as it loads; loading buttons keep their width. Every content-loading state is a
skeleton shaped like the content it stands in for: the same rows, the same line heights, the same
layout (a board screen's skeleton is that screen, with the board's square), never bare "Loading…"
text. A skeleton is a plain conditional render beside the component it mirrors, sharing its row
and layout classes so the two can't drift apart, not a Suspense boundary. Its only words are
its label, read out once (`ui/Skeleton`). Where what arrives can be of a different kind (an empty
state or the content), the skeleton has the shape of the usual one, and only the other changes the
layout when it arrives.

## Copy

**UX-30 Clarity first; a coach's voice.** Clarity overrides everything else, tone included. The
player knows the rules but not the strategy (roughly 600 to 1400 rated), so use plain words and
explain any chess term the first time it matters. The voice is a good coach: calm, honest and
encouraging. Describe the move and what it led to, never the player ("Your move left the knight
undefended", not "You blundered"). Praise only what was earned, specifically ("You fixed the
weakness before it cost you"); an exclamation mark only for a genuine success, at most one per
screen. No jokes in errors, the allowance or account settings. Buttons say what they do: a verb
and its object.

| Before                                    | After                                                                                        |
| :---------------------------------------- | :------------------------------------------------------------------------------------------- |
| "Blunder! You hung your knight."          | "Your move left the knight on f3 undefended."                                                |
| "Something went wrong. Please try again." | "Your move wasn't saved because the connection dropped. It's still on the board. Try again." |
| Button: "OK"                              | "Rewind to before Nf3"                                                                       |

**UX-31 Punctuation and words are per-locale style.** Each locale has its own style items, applied
in that locale's catalogue. English (en-GB, en-US): no em dash (use a hyphen, colon, semicolon or
comma), and no "lands" (land, landed, landing) for arriving or appearing; say what happens. Every
locale: no emoji; use an icon. When a locale is added, its review lists that language's own items.
These apply to user-facing copy, not code comments.

**UX-32 Every string comes from the catalogue.** No user-facing string is hardcoded in a component:
text, `aria-label`, `title`, `placeholder`, `alt` and error messages all come from the message
catalogue (`apps/web/messages/<locale>.json`, rendered as `m.key()`; see
[`README.md`](README.md)). en-GB is the source locale; every key exists in every catalogue.
Messages use named placeholders and plural variants; never concatenate fragments or build a
sentence from parts, because word order differs by language. Spelling and vocabulary follow the
locale (colour and color), never one hardcoded variant.

Two exceptions. React Aria's own built-in strings are localised through its `I18nProvider`
([`components.md`](components.md)). Text from loaded content comes from the content, by
locale: a principle pack's (a rule's title and teaching text, [`rules.md`](../spec/rules.md),
Text) and the opening registry's (an opening page's title, sections, principles' lines and
sources, [`openings.md`](../spec/openings.md), Text). Both are written outside the app's code,
by us, a coach or an LLM, as data checked when it is loaded, while the catalogue is compiled
into the app, so their text can't be in it. It is shown only as plain text, never as markup or
through a catalogue message (one exception: words an opening's author bound to a line, which
the loader has already read out of the text, are a button, UX-114), in the player's locale where the content has it and in en-GB
otherwise; an opening page falls back as a whole, so it never mixes two locales. Each loader
refuses an em dash or an emoji in it (UX-31). The words round it (a page's headings, its
labels) are catalogue text as usual.

**UX-33 Numbers, dates and lists use Intl.** Format dates, numbers, lists and plurals with `Intl`,
passing the active locale (`getLocale()`), never hand-built and never the browser default by
accident. A count inside a sentence is a plural message, not a number glued to a word ("3
lessons", not `${n} lessons`). Join inline facts with `·`.

**UX-59 One word for each thing.** Use the same word for the same thing everywhere, in labels,
buttons, headings and errors. The glossary (en-GB; each locale keeps its own list):

| Word              | Means                                                                                  | Not                                    |
| :---------------- | :------------------------------------------------------------------------------------- | :------------------------------------- |
| game              | one game against the opponent                                                          | match                                  |
| move              | one player's move                                                                      | ply, half-move, turn                   |
| opponent          | the side the player plays against                                                      | bot, computer, AI                      |
| engine            | Stockfish, only when we mean its analysis or its prediction                            | AI, computer                           |
| balance of power  | the engine's evaluation of who's ahead after each move, as the review's graph shows it | eval, evaluation bar, advantage, score |
| mistake           | a move with a clearly better alternative that cost, or would have cost, the player     | blunder, inaccuracy, error             |
| missed chance     | a clearly better option the player didn't take                                         |                                        |
| better move       | a costly move's alternative, which the engine judged better (UX-117)                   | best move, engine move, correct move   |
| winning chances   | the player's chance of winning in percent, as the engine judges it; a change is points | win probability, accuracy, eval        |
| costly move       | a move of the player's that lost 10 or more points of winning chances (UX-115)         | inaccuracy, blunder, bad move          |
| best              | in the review, a move of the player's that was the engine's own choice (UX-116)        | correct, perfect, good                 |
| engine's choice   | the move the engine's line before one of the player's moves starts with (UX-127)       | best move; better move if not costly   |
| think time        | the minimum wait before a move plays, set per game; none in the opening book (UX-122)  | delay, timer, cooldown                 |
| held move         | a move the player has made that waits for the think time to end                        | queued, pending, premove               |
| stop waiting      | turn the think-time wait off while the player's lead lasts, once clearly winning       | skip, disable, cancel                  |
| lesson            | a mistake or missed chance, explained; what Settings turns on and off                  | tip, card                              |
| principle         | one idea from the curriculum ("Keep your king safe")                                   | rule, tip, theme                       |
| coach             | the voice of the AI explanation ("Your coach")                                         | AI tutor, assistant, bot               |
| AI explanation    | one explanation written by the coach; the unit of the monthly allowance                | credit, token, analysis                |
| rewind            | go back to before the mistake and play on from there                                   | undo, take back                        |
| undo, redo        | remove the player's latest move and the opponent's reply; play them again              | take back, takeback, rewind            |
| carry on          | continue the game after a lesson                                                       | resume, continue                       |
| resume            | go back to the game in progress ("Resume game")                                        | carry on, continue                     |
| resign            | end the game before it's over, as a loss; starting a new game mid-game does it too     | abandon, forfeit, end game, quit       |
| sign in, sign out | start and end a session; a new player's button is "Create account"                     | log in, log out, register              |

"Best" is a term here, distinct from "best move" in the "better move" row: that row keeps "best
move" from naming the move that would have been better, and does not ban the word. A translation
keeps a word for best (a move that was the engine's own choice) apart from its word for the better
move.

**UX-60 Copy mechanics.** Sentence case for every piece of UI text, buttons and headings included.
Put the key words first in headings, links and list items. A link's text names where it goes,
never "Learn more" or "click here". No full stop on labels, buttons, headings and other fragments;
a full sentence ends with one. Numbers are numerals, formatted with `Intl` (UX-33). Errors don't
say "please", "sorry" or "oops"; they say what happened and what to do (UX-14). Keep sentences
under about 20 words.

## Typography

**UX-34 Contrast through extremes.** Make hierarchy clear with weight, size and colour (`fg`
against `fg-muted`) used boldly, not many small steps. When the important thing does not stand out,
first quieten what competes with it before making it louder.

**UX-47 Text on a fill uses that fill's colours.** `fg-muted` is for neutral surfaces; on a tinted
fill (`warning-subtle`, `chance-subtle`, `success-subtle`) text uses `fg` or the fill's own colour. Never
lower text contrast with `opacity`.

**UX-48 Labels are a last resort.** When showing data rather than asking for it, fold the label into
the value: "12 lessons", "Found it yourself 3 of 5 times", not "Lessons: 12". Form fields always
keep their visible label.

**UX-51 Mixed sizes on one line share a baseline.** Align text of different sizes on one line with
`align-items: baseline`, not `center`. Centre only when one side is a box (a button, an icon).

**UX-52 Numbers hold still and line up.** A number that changes in place (a count, "Move 3 of 8")
uses `font-variant-numeric: tabular-nums`. Numbers in a column are end-aligned and tabular.

**UX-110 A serif to read, a sans to press.** What the player reads as prose (headings, a lesson's
principle, the coach's explanation and notes, the focus on the progress page) is set in the serif.
What they press, scan or glance at (controls, the move list, labels, status, numbers) is in the
sans. A small label above a section is in the sans even when it is a heading. Never a third family.

**UX-53 Centre only short text.** Centre a headline or a block of at most two lines. Anything
longer is start-aligned (`text-align: start`). One text alignment per view.

## Accessibility and code

**UX-36 Never colour alone.** Every status has text or a shape as well as a colour. Decorative
icons are `aria-hidden`; icon-only buttons have a label. On the board this means UX-101.

**UX-123 Icons hint at what they mean.** A mark or an icon uses a pictogram that suggests its
meaning where one exists: a star for a move that was the engine's own choice, an arrow pointing
down for a move that lost ground, a book for leaving the opening book, a graduation cap for a
lesson, a speech bubble for a coach's note. A plain shape (a circle, a
diamond) is the fallback only where no pictogram reads clearly at the mark's size. Either way it
is never colour alone (UX-36), no two meanings share a shape (UX-107), and every mark has its
entry in its legend (UX-107). A mark is 16px, an outline pictogram drawn with a heavier stroke
than an action's icon (2.5 on lucide's grid), in a colour with at least 3:1 contrast on both
themes' backgrounds, so it reads at a glance beside a move without making its row taller.

**UX-124 A chart says its direction in words, and is picked from by press.** A sentence with the
chart says what changed ("Better by 1.4"), so the direction is never the picture's alone (UX-36).
The value axis starts at 0, with a few round labels, and says which way is better where that isn't
obvious. Touch has no hover (UX-23): a press anywhere on the chart picks the game nearest it, the
arrow keys step one game at a time (a slider, each game read out in words), and a box under the
chart shows the picked game, the latest to start with. The axis is games, not days: every game
takes the same width, the ends say "Oldest game" and "Latest game", never dates (a player may play
ten games in a day), and the picked game says its place and date ("Game 7 of 20, 3 Dec: 2
lessons"). A chart shows the 50 most recent games, all that progress counts, unless it is zoomed
(UX-133). The sentence compares the newer half of the games shown with the older half.
Its marks take their colour from the game's result and nothing else (UX-131): the colours of a best
move, a costly move and a lesson keep those meanings, and the average's line stays muted. One
component draws them (`TrendChart`).

**UX-133 A chart of games zooms, and its page's figures follow.** The progress page's trend and a
principle's "Lessons per game" can show the latest 10, 20, 50, 100 or 200 games, 50 to start with.
The zoom changes which games are loaded, so every figure on the page (its totals, each principle's
count, the sentence and the chart) is about the same games. Practice, and whether it is offered,
never follows it: practice draws on the latest 50.

Two icon buttons beside the chart's heading, with the number of games loaded between them, are the
way to zoom. Pinching the chart, or ctrl+wheel over it (a trackpad's pinch), does the same, and is
only ever a shortcut (UX-23); a pinch never picks a game. A button is disabled where there is
nowhere further to go, or no more games to show, and focus on it moves to the other. The buttons
stay when there is too little to draw a chart, so the player can always zoom back out. When too few
of the games shown have move marks for a trend, the page always gives a way on. It points to
zooming out wherever there is a further zoom, and offers New game when it shows every game there is
or at least 50, as older games are the likeliest to lack marks. At 200 games, New game is the only
way on. The page says how many more games to play only when it shows every game there is. While
another zoom loads the page keeps what it shows (UX-27). Marks get narrower as games are added; the
picked one keeps its size.

| Where                 | Copy (en-GB)                                                                           |
| :-------------------- | :------------------------------------------------------------------------------------- |
| The buttons           | "Zoom in to fewer games", "Zoom out to more games"                                     |
| Between them          | "50 games"                                                                             |
| The trend             | "Latest 25 games with move marks: 3.0 points lost per move. Oldest 25 with them: 5.0." |
| Too few marks in view | "Too few of the games shown have move marks for a trend. Zoom out to show more games." |
| No lesson in view     | "No lessons in your last 10 games."                                                    |

**UX-128 A chart marks a game by shape, and says what the mark means.** A mark on one game's point
(a ring round a dot) is a shape, never a colour alone (UX-36), drawn with a border so forced
colours keep it, and a key line under the chart says what it means in words ("A ring
means rewinds or undos were recorded."), shown only when a game has the mark, on a line kept for
it either way (UX-27). It never says that a game without the mark had none, as an older save may
not have recorded it. The mark never needs hover: the box under the chart gives the picked game's
figures behind it (UX-124). One line on the chart
at most; a second measure goes in the box, not as another line.

**UX-131 A chart's marks are coloured by the game's result.** Green for a win, red for a loss, grey
for a draw (the `result-*` tokens in [`components.md`](components.md)), on every chart of games. A
game with no result, stopped early or still being played, is a hollow mark, so it never looks like
a draw. Never colour alone (UX-36): a win is lighter than a loss, a key under the chart puts each
colour into words, and the box under it says the picked game's result, as does the slider to a
screen reader. The key always has "Won", "Lost" and "Drawn", so it stays the same as games are
added, and "No result" only when a game has none. The colour says how the game ended, never whether
the chart's value was good or bad. The picked mark keeps its result's colour, and is told apart by
its size and an ink outline, over the slider's line. The ring for rewinds and undos (UX-128) goes
round a mark of any result.

| Where                       | Copy (en-GB)                          |
| :-------------------------- | :------------------------------------ |
| The key                     | "Won", "Lost", "Drawn", "No result"   |
| The key, to a screen reader | "How each game ended"                 |
| The slider's picked game    | "Game 7 of 20, 3 Dec: 2 lessons. Won" |

**UX-37 Controls come from `ui/`.** Every control is a primitive in `apps/web/src/ui/`, wrapping
React Aria Components (D15); feature code never builds its own. If one is missing, add it to `ui/`
first. How to write one, and the tokens it may use: [`components.md`](components.md). An optional
prop with a default must be what nearly every caller wants and environment-agnostic; behaviour
tied to one caller, endpoint or flow is a required prop.

**UX-38 Appearance is checked by eye, not by unit test.** Tests assert what a user can read, press
and what the app sends, selecting by role and accessible name. Don't assert classes or computed
styles; verify layout and appearance in a real browser, in light and dark, at 375px wide and on a
desktop. Then squint: the view's one primary action and its most important content should still
stand out.

**UX-111 The theme is a setting.** Light or dark follows the device until the player chooses
one in the account menu: System (the default), Light or Dark, as radio items with a check beside
the chosen one (UX-36). The choice applies at once, with no Save (UX-9), and is remembered on this
device (UX-18). Every page honours it from the first paint, so the other theme never flashes:
signed-out screens and the landing page too, though only the account menu offers the choice.
Style for "the dark theme", never for the device's setting alone (components.md, Tokens).

## Localisation

**UX-39 Locale is a setting.** The locale is the player's saved choice, otherwise the browser's
preferred languages matched to a shipped locale, otherwise en-GB; it never comes from the URL.
`<html lang>` follows it. Don't assume left-to-right in layout code: use logical properties
(`margin-inline-start`, `inset-inline-end`, `text-align: start`).

**UX-40 Layout survives text expansion.** Many languages run about 30% longer than English, so build
for that before any of them ship. No fixed-width buttons or columns that clip; essential labels
wrap rather than truncate (UX-6).

**UX-41 Player content is user data.** A player's name and anything else they typed is shown exactly
as entered and never translated. Text we generate (lessons, principles, AI explanations) is ours
and is shown in the player's locale.

## Actions

**UX-42 Preview, then commit explicitly.** A change that replaces content or is hard to reverse is
previewed first and commits only on an explicit action named for what it does, with Cancel. When
the player cannot know the result in advance, preview-then-commit beats commit-then-undo.

**UX-43 Feedback belongs to the action.** Confirmation, errors and Undo appear where the player
acted, or in the shared toast region, and are labelled with the action.

**UX-44 Important controls are not quiet.** A control the player needs at the moment of need (Rewind,
Carry on, Start game) has a visible label and normal-contrast styling. Low-emphasis styling is for
secondary actions only. Put an action next to the thing it acts on, and show it rather than hide
it in a menu when there is room.

## Chess

**UX-100 The board works for everyone.** Click-to-move and drag both work, everywhere a move can be
made. The board is usable with a keyboard and a screen reader: a square can be reached and a move
made without a pointer, and the position and the last move can be read out.

**UX-101 Board marks are never colour alone.** Last move, selection, legal targets and arrows each
differ by shape or pattern as well as colour (a dot for a move, a ring for a capture), and arrows
are always explained by a caption in text ("What happened", "The better move, then…"). In a
review's replay, just before a lesson's mistake, the move about to be played is the red arrow and
the lesson's better move, when it has one to show, the green. The caption, under the board, names
each arrow's move ("Red: Ng5, yours. Green: Nc3, better."), so the squares tell the
arrows apart without their colours. Its moves have no numbers (UX-106): both are the move about to
be played, which the lesson's note, above the caption, numbers. The caption takes the key hint's
line while the arrows show, so nothing moves (UX-27). Its words are few so that, whatever the
moves, it fits that one line on a 320px screen.

**UX-102 Engine time is visible.** Whenever play waits on the engine, the status line above the board
says what is happening within 100ms (UX-11), and it is a live region (`role="status"`). The board
never looks ready while it is not: no move is accepted until it is the player's turn.

**UX-103 Predictions are labelled.** A line the engine predicted is always labelled as a prediction;
moves that were really played are labelled as what happened. Never present a prediction as fact.

**UX-104 Teach only what we measured.** Lesson text states only facts the core measured (`facts()`),
and an AI explanation is written from those same facts and labelled as AI-written. Neither claims a
reason the analysis does not support. When unsure, say less. A move without a lesson gets no reason
the player did not ask for; an explanation they ask for on a move they opened is allowed (UX-127). A
lesson's reveal still gives its principle.

**UX-105 One interruption at a time.** A lesson is the only thing that pauses play. Other feedback
(an error, a toast, the allowance) waits or appears in context, and never covers the board while
it is the player's move. The "opponent spotted something" toast goes when a lesson opens, so it
never covers the lesson's buttons.

**UX-122 Think time can be stopped when the player is clearly winning.** With a think time set
(UX-18), a held move waits for it. Some moves never wait: the player's first, a lesson's better move
where the lesson was, and every move made while the game is still in the opening book (the position
before the move is on a line of the opening table, as for "no lessons on book moves"), the move that
leaves the book too. Once any move of the game has reached a position on no line, moves wait even if
it transposes back into the book, however late it left and though no named line went on from where
it was, as they do without the book (still loading, or failed) or from a set-up position. A move
already held when the book finishes loading still waits. Nor does a move wait when it is the only
legal one in the position at the start of the player's turn (out of check, a recapture or anything
else), in the book or out of it; otherwise the wait applies as before. The new-game form says so:
"Your first move, moves in the opening book and your only legal move play at once." Everything
about that wait is in the status line above the board (UX-102): the count, Cancel move and, when it
applies, Stop waiting, on one 44px line on a phone (UX-23, UX-27; the count shrinks to the time
alone beside Stop waiting). Stop waiting is a button there, never a dialog: nothing covers the board
on the player's move (UX-105). It is offered only while the player can move and a later move would
wait (never before the first, nor in the book, nor with only one legal move) and the player is
clearly winning: at least +500 centipawns by the engine's score for the position on the board (a
mate counts), the same score the review's winning chances come from (UX-59). One press turns the
wait off for the rest of the game, or until the lead falls away (below), and plays a
held move at once. It is per game, in memory only, never saved (UX-18), and a new game starts
waiting again. The wait comes back when the score falls below +300 centipawns, a lower line than the
offer's so that a lead near the line does not switch it on and off; the status line says "Waiting is
back" once, as a live region (UX-102). No score is ever shown. A take-back does not restore the wait
by itself: only the score does. The words (en-GB): button "Stop waiting" (its visible text is its
accessible name), count "Move plays in 10s" or just "10s" beside Stop waiting, status "Your move.
Waiting is back."

**UX-106 Moves go through one formatter.** Moves are written in standard algebraic notation with move
numbers ("12. Nf3", "12… Nf6"; the caption of a replay's arrows is the exception, UX-101), always
through one formatter, never hand-built, and shown in
figurines ("12. ♘f3"), as a chess book prints them, the same in every language. Text becomes
figurines only where it is shown: `<Notation>` and `<Figurines>` (`components/Notation.tsx`)
render the figurines `aria-hidden` beside the letters for screen readers, so the text in the
catalogue, the LLM's input and accessible names keep the letters. A move's accessible name reads
it in words from the catalogue ("knight to f3").

**UX-107 Marks are explained on press.** A mark that carries meaning, like the replay's graduation
cap for a lesson's move, crossed swords for the opponent's move that punished it or took the
chance away, a lightning bolt for a move played at full strength and a speech bubble for a move
with a coach's note (pictograms, UX-123), has a legend the player presses open
(`ui/Popover`), never a hover tooltip, so touch can read it too (UX-23). The legend shows the same
mark components as the place it explains, `aria-hidden`, beside words that carry the meaning
(UX-36), and lists only the kinds of mark on screen. The replay graph uses the move list's lesson
marks, and no two meanings share a shape: a lesson's move and the move that punished it (or took the
chance away) are two shapes, the cap then the swords, with colour telling a mistake from a missed
chance; a full-strength move is another shape. On the graph each has a thin halo of the graph's
background around its strokes, so its line doesn't cross it. The move that left the opening book has a book:
the one mark that is itself pressed, because what it explains (the book's moves there) belongs to that
move alone. Its popover says it in one line, naming the opening the game had reached before it
when the table names one ("Left the Italian Game here. Book moves: Nc6, e6.", the name a link
to its page under UX-113; otherwise "Left the opening book here. Book moves: Nc6, e6."), and
the legend lists it like the others.

**UX-113 An opening's name leads to its page, where it has one.** Each opening in the registry
has a page, public like the licences: its title and idea, its line on a board to step through as
a review's replay is, then what it is, when to play it, its strengths and weaknesses, what it
sets up, common mistakes and what to do when the opponent plays it, the principles it teaches,
related openings and its sources. How far its text has been checked is for its authors and is
never shown. Wherever the app shows an opening's name (the review, the game in progress, where
a game left the book, the opening picker's "Read more"), the name is a link to the page of the
most specific entry that matches it, and only then: a name without a page stays plain text, with
no placeholder or "coming soon" (UX-54). The name is plain until the registry has loaded and
then becomes a link in place, in the same words and size, so nothing moves (UX-27). In the game
in progress the name is worked out from both sides' moves so far, as the review's is, and follows
the game (the Italian Game becomes the Giuoco Piano); it is one line at the top of the moves
panel, outside the list that scrolls, so it shows in the collapsed drawer. Its page opens in a new
tab (UX-112). An opening that is one side's says whose, in words: "You" or "Opponent". The
variation decides when it is a gambit or an attack (the Smith-Morra Gambit is White's, though the
Sicilian is Black's), otherwise the family (a defence or a Black system is Black's, an attack
White's). A gambit is the side's that offered it (From's Gambit is Black's); once answered, a White
gambit is both sides' and says nothing. Only one-sided openings say whose; one both sides play into
(the Italian Game) says nothing. Once the game leaves the book the line keeps the name it had
there, whatever the game transposes into later, and adds "Left the opening book at move 4." Until the book names a move, and for a game from
another start, there is no line, and no room is kept for one. A principle
on the page links to the principle's page only when signed in, as that page needs an account.
Words in its idea and sections that its author bound to a line of moves open that line's board
(UX-114); the rest of its text is plain.

**UX-114 Words can show their board.** A phrase or sentence in an opening page's text that
describes a position, or the moves written in it ("4.Ng5 d5 5.exd5"), can open the board it
describes. It is one button (`LineSpan`): the words as they are, in the text's own look, then a
small board icon after them, kept on the last word's line. The icon is the cue, always shown,
so it works on touch and needs no hover (UX-23, UX-36); screen readers hear the words, then
"(show on the board)". Hover, only on a device that can hover, and pressing tint the
background and change nothing else: no weight, size, padding, border or underline, so the words
never move or rewrap, and the tint follows each line a span wraps onto. Keyboard focus shows the
focus ring (UX-22). On a touch screen its target is the line it sits on, like a move in a
sentence, and the icon's grows to 44px without stretching the line. Pressed, it opens a sheet
(`Sheet`) on the position the words describe, with the line's moves for both sides, numbered,
under the board, to step back through how it got there (buttons, the arrow keys, Home and End,
as in a replay); Esc closes it and returns focus to the words. A sheet, not a popover, because a
popover only gets the room on one side of the words, and the board, the stepper and the moves
must all be in view without scrolling: below 40rem it is a bottom sheet the full width, from
there up a panel in the middle, and the board shrinks to leave the stepper and the moves their
room. Only the author binds words, and
each binding must show exactly what its words say; nothing is bound by guessing, and unmarked
text stays plain. A span never holds another span or a link.

**UX-108 Imported games are material for practice.** A game imported from elsewhere was played
against a real person, not our opponent. Its review says what happened in that game, and never
claims what our opponent or a stronger player would have done, that the opponent played at full
strength, or that something was "shown during the game". A lesson the real opponent did not punish
says so neutrally ("This didn't lead to a quick punishment in this game"). An imported game is dated
by when its PGN says it was played, not when it was imported, and the import flow offers it as a way
to practise, not as an analysis board.

**UX-109 A long on-device task shows where it is and can be stopped.** Work that takes longer than a
moment, like analysing imported games, shows where it is in text and in a progress bar (which game,
and how far through it), and has a Stop button. Screen readers hear it at the level of whole items
("Analysing game 2 of 5"), not every step. Stopping keeps the work already saved. Leaving the page
stops the task. When it ends, focus moves to the new heading, and a failure of one item never stops
the rest or leaves the page waiting.

**UX-115 The player's moves carry the engine's verdict in the move table.** In the review's move
table, each move the player made on the line on the board (`replay.line`) carries a mark for its
verdict, never the opponent's moves, judged against the engine's choice before the move: a star
for best, an arrow pointing down for costly (UX-120). A move is costly when it lost 10 or more
points of winning chances (one named constant in the core, not a setting yet); a move the engine
chose itself is never costly. A silent move has no mark (UX-116). The moves of an opening the
player chose to start from were not their choices and are not marked. There is no separate list
of the player's moves: the table is the list, and what the engine says of a move shows under it
when the move is selected (UX-117). A game whose save has no engine lines (saved before they
were kept) marks only its candidates: the player's moves its saved scores alone show may be
costly, by the rule that picks a coach's note's moves (D18: 150 centipawns and 10 points of
winning chances), each checked by the device's engine when the player asks (UX-117). Nothing
else is marked, as nothing has judged it, and a candidate that is a lesson's move shows its
lesson's mark (UX-118). A game in which every move is silent, or an old save with no candidate,
shows nothing extra in the table: no mark and no legend entry, so nothing stands in for what isn't
there (UX-54); a silent move's panel shows only once it is selected (UX-117).

**UX-116 Best is the engine's own move; small costs are silent.** A move is the engine's choice when
it is the same move as the engine's best line before it (`bestLines[i].move`), and only then is it
called best and marked with the star. A move that is not the engine's choice and cost under the
threshold is silent: it has no mark, label or claim in the table, and no figure anywhere, because
so small a cost may be noise (architecture §5.4) and we are never confidently wrong; selected, its
panel names the engine's choice and nothing more (UX-117). A move the engine judged equal in value
to its choice, but not the same move, is silent too: it is not called best. The table and the board
show a silent move as a normal move. A move the engine has no verdict on (a null engine line or
score for it in its save) has no mark and no panel either, as nothing judged it. A lesson's move
shows its lesson's mark whatever its verdict (UX-118): a lesson from a pack's rule needs no engine
line. Silent means nothing draws the player's attention to the move while they are not looking at
it; once they select it, its panel may say what the engine wanted (UX-117, UX-127).

**UX-117 Selecting a move shows what the engine says of it, under the table.** Selecting one of
the player's moves (pressing it in the table, or stepping the replay onto it) puts it on the board
as before, and the panel under the table, in the review panel, says what the engine says of that
move only:

- A costly move: one line with the move (UX-106), the points of winning chances it lost, a whole
  number, and the better move, with the arrow (UX-120), said in words for screen readers; then
  its comparison (UX-119), shown at once, as the move is already selected: nothing to open. The
  cost is the difference in winning chances between the better move and the move played, never
  below 0, and nothing says a cost under the threshold ("Nf3 was 0.3 points better" is noise,
  UX-104).
- A best move: one line saying it was the engine's own choice, with the star, and no figure, no
  line and no claim of why (until "Explain why" ships, UX-127).
- A silent move: one line naming the engine's choice, "Nf3 was the engine's choice", with no mark,
  no figure and no verdict: it is not called costly, not costly, worse or better, as its
  alternative may be of equal value. Under it, the engine's line is a button, a 44px target
  (UX-23), that opens the line's board and steps through it as every line does (UX-58, UX-119).
- A candidate: one line saying it may be costly, with no figure and no better move, because no
  search has found either yet; a note saying why (the game was saved before the review kept the
  engine's better moves); and "Check it".
- A lesson's move: "See its lesson", which opens the lesson's row, scrolled to and focused, as the
  note under the board does (UX-118); then, unless it was the engine's own choice, the engine's
  choice and its line as for a silent move, with no figure, even for a costly move: the lesson's
  futures are its comparison.
- A move not judged, the opponent's move or the start: no panel.

The engine's choice is named only once the move is selected: the table says nothing of a silent
move (UX-116). Each line starts with the move it is about, by its number ("Move 3, bishop to c4"
in words), and the engine's move is "the engine's choice", never "the best move", and "better"
only on a costly move's line (UX-59). UX-127 adds "Explain why" to these panels, decided and not
built yet.

One move has one number. A move with a diagnosed lesson shows the lesson's own figures, from its
deeper search, everywhere they appear, and a coach's note on a move (D18) quotes the figures of
its verdict. Three exceptions quote the evaluations before and after the move instead, a number
the panel does not show: a game saved before engine lines were kept (checking a move on the device
can show another figure); a move with no engine line in a newer save; and a move whose engine
line gives fewer winning chances than the move played (architecture §5.4). A move that was the
engine's own choice gets no note at all, as its star says it was best (William's decision). A
note can quote a loss under the threshold for a move that has no mark; it calls that a small
loss, not a blunder.

The panel is a region ("About this move") under the table, set apart from its last row by a gap
and a divider, as a group of its own (UX-49). The table is a bounded box in the review (20rem)
that scrolls itself, so the panel is never more than that below the move pressed. Pressing a move
in the table scrolls the review at once, as a list's navigation doesn't animate (UX-25), only as
far as it takes to show the panel and never so far that the move pressed leaves the view;
stepping with the keys, the stepper or the graph changes the panel without scrolling the review,
so a lesson being read stays put. When the panel shrinks, it keeps only the height that stops the
review's scroll being clamped, so a review at its end never pulls the table under the pointer
(UX-27); it gives that height up as the review scrolls away from its end, so a short panel keeps
blank space under it only where giving it up would move the table.

Pressing "Check it" has the device's engine search the position the move was played from, once,
at the device's depth (architecture §5.4). While it searches, the button waits with its name
unchanged (UX-12), with "Stop checking" beside it on the same line, so nothing moves (UX-27,
UX-109); a single search has no steps to count, so it has no progress bar. Stop puts the panel
back as it was at once and interrupts the engine's search, so checking again starts straight
away. If the search finds the move costly, by the same difference and threshold as every costly
move, the panel becomes that costly move's, with its comparison, and the move's mark
in the table becomes the arrow. If not costly, the panel says, as text, that the move was checked
and was not costly, or that it was best, only when it was the engine's own move (UX-116), and the
move's mark becomes the star, or none. A move checked and not costly also names the engine's
choice the search found, with its line to step through, as a silent move's panel does (William's
decision, 17 Dec 2026: the check has just found the line). If the engine fails, the panel says so in
an alert and stays a candidate's, so pressing "Check it" again tries again (UX-14). Focus goes to
what replaced the control that had it. Selecting another move stops a check as Stop does, as nothing
would show its progress or offer Stop, so the move is a candidate again; what a finished check found
shows whenever its move is selected again, kept while the review is open, never saved, and
searched again the next time.

| Where                             | Copy (en-GB)                                                                                                                             |
| :-------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------- |
| A best move, in the table         | its star, and "(best move)" after its name                                                                                               |
| A costly move, in the table       | its arrow, and "(a costly move)" after its name                                                                                          |
| A candidate, in the table         | its magnifying glass, and "(may be costly)" after its name                                                                               |
| The panel's name                  | "About this move"                                                                                                                        |
| A costly move's line              | "14. Bd3 · 18 points lost · Nf3 was better"                                                                                              |
| Its words for screen readers      | "Move 14, bishop to d3: 18 points of winning chances lost. Knight to f3 was better."                                                     |
| A best move's line                | "14. Nf3 · best: the engine's own choice"                                                                                                |
| Its words for screen readers      | "Move 14, knight to f3: best, the engine's own choice."                                                                                  |
| A silent move's line              | "14. Bd3 · Nf3 was the engine's choice"                                                                                                  |
| Its words for screen readers      | "Move 14, bishop to d3. Knight to f3 was the engine's choice."                                                                           |
| The engine's line, under it       | "The engine's line: 14. Nf3 Nc6 15. O-O", then the line in words for screen readers                                                      |
| A lesson's move                   | "See its lesson"                                                                                                                         |
| The comparison's board labels     | "Your line" / "The engine's line"                                                                                                        |
| The comparison's note             | "Your line is what happened in your game. The engine's line is how Nf3 could have gone, as the engine predicts."                         |
| The note, in an imported game     | "Your line is what happened in this game. The engine's line is how Nf3 could have gone, as the engine predicts the moves of both sides." |
| The difference, at the line's end | "With Nf3, the engine gave you 62% winning chances. After Bd3, 44%. 18 points lost."                                                     |
| A candidate's line                | "14. Bd3 · may be costly"                                                                                                                |
| Its words for screen readers      | "Move 14, bishop to d3: may be costly."                                                                                                  |
| Old save's note, under it         | "This game was saved before the review kept the engine's better moves. The engine checks a move when you ask."                           |
| Its action                        | "Check it", and while it checks, "Stop checking" beside it                                                                               |
| A check that failed               | "The engine stopped before it finished checking move 14. Check it again."                                                                |
| A checked move, not costly        | "14. Bd3 · checked: not costly · Nf3 was the engine's choice", then the engine's line                                                    |
| Its words for screen readers      | "Move 14, bishop to d3: checked, not costly. Knight to f3 was the engine's choice."                                                      |
| Its line, if it won't play        | "14. Bd3 · checked: not costly", and in words "Move 14, bishop to d3: checked, not costly."                                              |
| A saved line that won't play      | Nothing: a silent, lesson or costly move with a line that won't play from the move shows no panel and no row, as a move not judged does  |
| A checked move, the engine's own  | "14. Bd3 · checked: best"                                                                                                                |
| Its words for screen readers      | "Move 14, bishop to d3: checked, best."                                                                                                  |
| Offer to extend a comparison      | "The lines end before the difference shows in the pieces on the board." and "Extend the lines"                                           |
| Extending                         | "Extending the lines: move 4 of 10", over a progress bar, and "Stop extending"                                                           |
| Extending failed                  | "The engine stopped before it finished extending the lines. Try again."                                                                  |
| Extended                          | "The engine's line goes 10 moves further. Your line goes as far as the game did."                                                        |
| Legend: best                      | "Best: the engine's own choice"                                                                                                          |
| Legend: costly                    | "A costly move: it lost 10 or more points of winning chances"                                                                            |
| Legend: candidate                 | "A move that may be costly: the engine checks it when you ask"                                                                           |

**UX-118 One move, one panel.** Lessons stay the teaching, and a move with a lesson is that lesson:
it carries its lesson's mark in the table and no verdict mark, selecting it names its lesson under
the board as before, and its panel offers "See its lesson", where the engine's comparison (its
futures) already is, then names the engine's choice with its line and no figure (UX-117); "Explain
why" comes with UX-127. A costly move with no lesson shows its comparison in its panel, with no
principle, concept or claim of why (UX-104), except the explanation the player asks for (UX-127).
Selecting a move opens and closes no lesson.

**UX-119 An engine line steps like every line.** A costly move's comparison is the futures' layout
(`Futures`): what happened after the move played beside how the better move could have gone, with
one `Stepper` (UX-58). The better line is labelled the engine's prediction and what happened is
labelled as what happened (UX-103). It ends on the difference in winning chances, said in text in
a line held from the start, so nothing moves when it appears (UX-27). The difference names the
moves it compares, not the positions at the end of the lines: those come from the searches before
and after the move, not from the line's last position. Each move's comparison starts at its
start: selecting another costly move shows that move's from its first step.

A saved engine line is short (architecture §5.4), and can end before the difference shows on the
board. Then the comparison says so under the difference and offers "Extend the lines": the
device's engine carries the engine's line on from its end, by up to 10 more moves (counted as the
stepper counts them), with its progress in text and a progress bar and a Stop (UX-109), and what
happened goes on beside it as far as the game went. Stop leaves the lines as they were and
interrupts the engine's search, and selecting another move stops it as Stop does, as nothing
would show its progress. If the engine
adds no move, extending failed, and the comparison says so and offers it again. The stepper and
the boards then step through the longer lines, and the same difference is said again at their new
end: it is still the two moves' difference, so its numbers do not change, and nothing claims the
longer line's last position is worth them. The offer, the progress and the line saying how far the
lines went share one slot, as tall as the tallest, so nothing under it moves (UX-27). The longer
lines are kept while the review is open, never saved.

**UX-120 Verdict marks are pictograms, in the legend.** A best move's mark is a star, filled, in
the coach's colour, as a chess book marks a good move; a costly move's is an arrow pointing down,
as its winning chances went, in the colour of a mistake's consequences; a candidate's is a
magnifying glass, in the muted text colour, as only the engine's search can tell (UX-123). Each is
a shape no other mark in the table has, never colour alone (UX-36), drawn at the size of the
table's other marks, after the move, inside the move's button, so a tap on a mark steps to its
move like a tap on the move; a mark is not a target of its own, and the move's button is 44px on
touch (UX-23). The same goes for a lesson's, a full-strength move's and a note's marks; the book's
mark (UX-107) is its own button, so it sits after the move's, 8px away. On the move being shown a
mark sits on the surface colour, as none keeps 3:1 against the primary. Each move's name says its
verdict in words after the move ("(best move)",
"(a costly move)", "(may be costly)"). A move with a lesson shows the lesson's mark only. A silent
move and a move not judged have no mark anywhere. The table's legend (UX-107) lists each verdict
mark only when one is on screen, with the mark beside its words (the copy table, UX-117).

**UX-121 An imported game's verdicts say what happened.** In an imported game (UX-108) the
comparison's board for the move played is the real game, labelled as what happened, and the
better move's line is the engine's prediction for both sides. Nothing says what the real
opponent, our opponent or a stronger player would have done.

**UX-127 A selected move names the engine's choice, and explains it on request.** Decided by William
(17 Dec 2026). Built: the engine's choice and its line in the panel of a silent move, a lesson's
move and a candidate checked and not costly (UX-117 describes them). Planned, not built yet:
"Explain why", below. It is planned instead of stage 4 of architecture §5.4 (decisions.md), and
clarifies what UX-104, UX-116, UX-117 and UX-118 mean for a move the player has selected: nothing
about it shows while they are not looking at it (no mark, label or reason), and once they select it
the panel may say what the engine wanted and, if they ask, what the engine's choice pursued and how
it differs from the move played (for a silent move the two may be equal in value). It covers each of
the player's own moves with a stored engine line (`bestLines[i]`), never the opponent's, a move not
judged, or the moves of an opening the player chose to start from. The panel's rows:

- A best move: "best: the engine's own choice", as UX-117, then "Explain why" (why it was best).
- A silent move: the engine's choice and its line, as UX-117 (built), then "Explain why".
- A costly move: its line, figure and comparison, as UX-117, then "Explain why".
- A lesson's move: "See its lesson", then the engine's choice, as UX-117 (built), then "Explain
  why".
- A candidate in a game saved before engine lines were kept (UX-115): as UX-117. Once checked,
  whatever the check found, it gets "Explain why" too: the device sends the line its check found,
  which the server cannot check, as with `bestLines` (D4; William's decision, 17 Dec 2026).

"Explain why" is a `Button` (UX-37), its target 44px (UX-23), with nothing
shown only on hover. It asks once per move: while the coach writes, it waits with its label
unchanged (UX-12) and a skeleton holds the text's place (UX-27); when the text arrives it
replaces the button, and focus moves to the text. If writing fails, an alert says so and offers
to try again (UX-14). A text the guardrail drops is never shown: the panel says the coach could
not explain the move, and no text beats a wrong one. Whether a dropped text can be asked for
again is decided in the build PR (architecture §5.4). A move already explained shows its text when
selected, with no button and no new call to the model. No coach on the instance: no button
(UX-54). The allowance is gated where the button is (UX-16). The text is labelled as the coach's
and AI-written (UX-104).

Wording. Each line says whose move it is about: the player's move, or the engine's. The move the
engine wanted is "the engine's choice", never "the best move", and "better" only for a costly
move, whose line already says so (UX-117): a silent move's alternative may be of equal value.
Only the player's own move is called best, when it was the engine's choice (UX-59). The coach's text says what the engine's line does, as the engine's prediction (UX-103),
and claims nothing the line does not show; in an imported game it says nothing of what the real
opponent would have done (UX-121).

| Where                          | Copy (en-GB), settled when built                                                     |
| :----------------------------- | :----------------------------------------------------------------------------------- |
| The button                     | "Explain why"                                                                        |
| While it writes                | "Your coach is writing an explanation…"                                              |
| Writing failed                 | "Your coach couldn't explain this move this time." and "Ask your coach again"        |
| The guardrail dropped the text | "Your coach couldn't explain this move without guessing, so there's no explanation." |

**UX-125 A lesson says how much its move lost.** Once the cause is known (picked, or shown), the
live reveal of a lesson shows the size of the swing under its headline and cause line, above the coach's note: the
winning chances after the player's move and with the better move, and the points between them,
whole numbers that add up. The figures are the lesson's own, from its deeper search (UX-117: one
move, one number), never the review's saved lines. The better move is a move button with a full
target (UX-23), so it shows on a board when pressed. A lesson opened from the review shows no swing. Not while the player looks for the cause, as the figure would point at
the move. A loss under the threshold (UX-115), or a lesson with no diagnosed figures (a pack's
rule), shows nothing: no block, no placeholder. A forced mate is said as its whole percentage,
100% or 0%, with no "mate in" text. The figure is not a reason: why the move cost is the lesson's
own teaching (UX-118). It is a labelled group, its rows read as one sentence for screen readers,
and three short rows on a phone.

| Where                        | Copy (en-GB)                                                                                                         |
| :--------------------------- | :------------------------------------------------------------------------------------------------------------------- |
| The group's label            | "Winning chances"                                                                                                    |
| Its rows                     | "Your move · Nc3 · 44%", "Better move · Nf3 · 62%", "18 points lost"                                                 |
| Its words for screen readers | "Your move, knight to c3: 44% winning chances. Better move Nf3 (White's move 12: knight to f3): 62%. 18 points lost" |

**UX-129 Practice names a lesson only when the player chose it.** General practice is mixed and
unlabelled: nothing says what a position teaches until it is answered. A lesson's page offers
"Practise this lesson" as its primary button (UX-12) once a finished game has a position to
practise it with. While the player has the lesson turned off, the page says so and links to the
Lessons settings instead (UX-17). The session it opens has only that lesson's positions and always
names the lesson under its heading: by its title, or as "This lesson" when the title can't be
loaded. A way back to the lesson's page and a way to practise every lesson come last in the panel,
so on a short phone the drawer shows how an answer went without being opened. The move played and
the better move stay hidden until the answer, as in general practice. When there is nothing to
practise it says so of the lesson, not of practice as a whole (UX-17).

| Where                           | Copy (en-GB)                                                                                                                                   |
| :------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------- |
| The button                      | "Practise this lesson"                                                                                                                         |
| The lesson turned off           | "This lesson is turned off, so you can't practise it.", "Turn it on in Settings"                                                               |
| The lesson with no title        | "This lesson"                                                                                                                                  |
| Last in practice's panel        | "Back to this lesson", "Practise all lessons"                                                                                                  |
| No positions                    | "Nothing to practise for this lesson yet. Positions come from the mistakes in your finished games, while the lesson is turned on in Settings." |
| Every position done             | "Nothing to practise for this lesson right now: you've done every position that's due. The next one comes back {when}."                        |
| The session done, with more due | "Practise more positions"                                                                                                                      |

**UX-130 A lesson's page says what the lesson is and why it matters.** Under the title, one short
paragraph: what the lesson is, in a sentence or two, then a sentence on what following it gains or
ignoring it costs. It is about the lesson in general, never one move or game, gives no statistics about the player and
is always shown, never behind a press or a hover. It doesn't wait for the page's data, so nothing
moves (UX-27). Every built-in lesson has both; one from a pack that isn't built in has neither, and
its page leaves the paragraph out (UX-54).

| Part           | Copy (en-GB), for "Develop before you bring the queen out"                                                                    |
| :------------- | :---------------------------------------------------------------------------------------------------------------------------- |
| What it is     | "In the opening, bring out your knights and bishops first. Move your queen early only when it wins something or you have to." |
| Why it matters | "Cheaper pieces can attack an early queen, so you spend moves saving it while your opponent develops."                        |

**UX-132 Home leads with one thing to do next.** The app's first page (`/app/`) never opens a game
by itself. Its heading, a line under it and its one primary button (UX-12) are chosen by the first
of these that is true: a game is in progress; a practice position is due; neither. "New game" is
beside the first two as the secondary button; the third is also what a new player sees, with
"Change options" leading to the new game form (`/app/new`). "Start a game" starts one with the
choices remembered (UX-18). The header leaves out the current game and New game here, as the page
offers them.

Under it, only once there is something to show (UX-17): "Your focus", the progress page's focus
once it has come up more than once, with its direction in words (UX-124) and no figure; and
"Recent games", the last three finished games, each a link to its review. The direction is the one
the principle's own page gives: lessons a game in the older half of the recent games against the
newer half. With too few games to compare, the sentence claims no direction. The practice line and
button never name a lesson (UX-129). The line gives every position due; the button gives no number,
as one session may hold fewer.

A game in progress that fails to load is not the same as having none. Home, the board (`/app/play`)
and the new game form then stay where they are and offer no new game, which would resign the game
unasked (UX-15): an alert says so, with "Try again". While it tries, the page keeps what it shows
and the button waits (UX-12), rather than going back to skeletons.

A game that fails to start is said on the page it was started from (UX-14), and forgotten once the
player leaves having seen it. If they had left before it failed, a toast says so wherever they are.

Home shows no charts, openings, streaks or settings. What chooses the primary action is waited for,
as a skeleton; the sections under it come together, so nothing moves (UX-27). That holds on coming
back too: a request that failed on an earlier visit is asked for again, and waited for the same way.

The new game form can be opened at its address, or with Back, while a game is in progress. Starting
a game there then asks first, as New game does (UX-15).

| Where                       | Copy (en-GB)                                                                                                                            |
| :-------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------- |
| A game in progress          | "Game in progress", "vs 1400 · you are White · move 12", "Resume game", "New game"                                                      |
| Positions due               | "Practise your mistakes", "6 positions from your own games are ready.", "Practise now", "New game"                                      |
| Neither                     | "Learn from your own mistakes", then the line below, "Start a game", "Change options"                                                   |
| Its line                    | "Play a game: when a mistake comes back to bite you, it pauses and shows you the move that caused it."                                  |
| The focus, with a direction | "This comes up less often than it used to.", "This comes up more often than it used to.", "This comes up about as often as it used to." |
| The focus, without one      | "This comes up most in your recent games."                                                                                              |
| The focus's link            | "See your progress on it"                                                                                                               |
| A recent game               | "vs 1400 · Won", "3 lessons"; an imported game with no rating leaves out "vs 1400"                                                      |
| Under them                  | "See all games"                                                                                                                         |
| The game didn't load        | "Couldn't check for a game in progress. Check your connection and try again.", "Try again"                                              |
| The game didn't start, away | "Your new game didn't start.", then why and what to do                                                                                  |
| Back, on a game opened here | "Back to home"                                                                                                                          |

## Known gaps

Parts of the current UI don't meet these rules yet. Fix them when you touch that code, not as
drive-by changes in an unrelated PR:

- UX-32: the landing page (`apps/web/landing/`) is static English HTML. The sample explanation
  that the fake LLM writes in development (`FAKE_LLM=1`) is English whatever the locale. When a
  piece is dragged with the pointer, react-chessboard's drag library (dnd-kit) announces it to
  screen readers in its own English; react-chessboard doesn't let us replace that text.
  Keyboard moves don't use it. Opening names in the review ("Sicilian Defense: Najdorf Variation"),
  in the rows of Your games and in its Opening filter (the family, "Sicilian Defense") are the
  opening table's, in English (US spelling), whatever the locale. The openings offered on
  the new-game screen are named from the catalogue, so in en-GB the review can call the
  "Sicilian Defence" the player chose "Sicilian Defense".
- UX-41: an AI explanation is written once, in the locale it was first asked for; changing
  locale later doesn't rewrite it. Lessons in games saved before lesson text moved to the
  catalogue keep their trigger sentence in English when the game was rewound past it.
- UX-60: some existing copy says "please" in errors; reword it when you touch it.
- UX-106: the board reads moves in words (`spokenMove` in `apps/web/src/lib/moves.ts`), and
  lesson moves go through `moveText()` in `@chess-teacher/lesson-text`, but lesson moves have no
  spoken form yet. Toasts (`ui/Toast` takes a string) show moves in letters, not figurines.
