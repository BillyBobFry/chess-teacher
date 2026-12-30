# Components and styling

How the web app's UI is built: React Aria Components for behaviour, Tailwind for styling, a
theme of semantic tokens, and one folder of wrapped controls (D15 in
[`../architecture.md`](../architecture.md)). Behaviour and copy rules are in
[`ux-principles.md`](ux-principles.md) and win on conflict.

## Two folders

- **`apps/web/src/ui/`: primitives.** One file per control (`Button.tsx`, `Dialog.tsx`,
  `Menu.tsx`, `RadioGroup.tsx`, `TextField.tsx`...). Each wraps a React Aria component where
  React Aria has one, and owns all of its styling. This folder is the list of what exists.
- **`apps/web/src/components/`: features.** Screens and pieces of the game (`Reveal`,
  `NewGame`, `Futures`). They compose primitives and lay them out with Tailwind utilities.

Feature code never renders a raw interactive element (`<button>`, `<input>`, `<select>`,
`<textarea>`, `<dialog>`) and never imports `react-aria-components` or `react-aria`; it uses
`ui/`. Lint enforces both. If the control you need isn't in `ui/`, add it there first, following the
pattern below, rather than building it inside a feature.

The board is the exception: `Board.tsx` and its keyboard grid are a chess-specific widget built
on react-chessboard (UX-100), not a primitive.

## Writing a primitive

- **Wrap the React Aria component** and pass its props through, so callers get its API
  (`onPress`, `isDisabled`, `isSelected`...). Don't rename them.
  The one exception is `InlineButton`: React Aria Components' `Button` can only render a
  `<button>`, which can't wrap across lines, so it is a span built with the `react-aria` hooks
  (`useButton`, `useHover`, `useFocusRing`), and it is only ever a `PopoverTrigger`'s trigger.
  A move or a line of moves inside a sentence is one, with the `move` look (underlined, UX-61);
  words bound to a line on an opening's page (UX-114) are one with the `words` look, the text as
  it is, whose states change only its background and whose hover is also under
  `[@media(hover:hover)]`. Its icon's 44px touch target is an absolutely placed pseudo-element,
  never a `min-h-11` that would stretch the line. A span can't take a 44px target, so a move
  in the move list is a `Button` instead, whose `inline` variant gives it the target on a coarse
  pointer (UX-23) rather than a caller's `className`.
- **`Switch`** (`ui/Switch`) is an on or off choice that applies at once (UX-56). `description`
  is required: one line under the label, lined up with its text and read out with the switch.
  `aside` is required too (pass `null` for none): data about the choice, such as a count, at
  the end of the label's line and outside its name; when a long label wraps it onto a line of
  its own it lines up with the label's text.
- **Variants are a small, closed union** declared with `tv()` from `tailwind-variants`
  (`variant: "primary" | "secondary" | "critical" | "link"`). A default must be what nearly
  every caller wants (UX-37); otherwise the prop is required.
  `Button`'s `isPending` is UX-12's loading state: it can't be pressed, and a spinner covers the
  label, which keeps the width and the name. Don't swap the label for a status.
  `Link` adds `text`, a link inside a sentence: it stays inline and wraps with the words round
  it, where the `link` look is an inline box; `primary` and `secondary`, a button's look for a link
  among buttons; and `heading`, the app's name in the header. A link that opens a new tab is a `NewTabLink`
  (`components/NewTabLink.tsx`), which adds the cue UX-112 asks for.
- **Style states with React Aria's data attributes**, not CSS pseudo-classes:
  `data-hovered:`, `data-pressed:`, `data-focus-visible:`, `data-disabled:`, `data-selected:`.
  React Aria doesn't report hover from touch, so nothing hover-only leaks onto phones (UX-23),
  and `data-focus-visible` is keyboard focus only (UX-22). Every hover style has a pressed
  style (UX-46).
- **Meet the rules once, in the primitive:** 44px targets (UX-23), named transitions and
  reduced motion (UX-25, UX-26), button states (UX-12). Callers then get them for free.
- **Text arrives as props or children**, never as a literal inside the primitive (UX-32).
- **Check that attributes reach the element.** React Aria passes through only the props it
  knows, and TypeScript doesn't check hyphenated attributes, so something like
  `aria-keyshortcuts` can vanish without an error. A primitive that needs one declares it as a
  prop and sets it on the element itself (see `ui/Button`).
- **`className` is for placement only**: margin, width, grid or flex placement. Colour,
  typography and state styling belong to the primitive's variants; if a caller needs a
  different look, add a variant. Classes are merged with `tailwind-merge` (through `tv()`), so a
  caller's class wins over the primitive's on the same property.

## Icons

Icons come from [Lucide](https://lucide.dev), through `lucide-react`. Import each one by name
(`import { Undo2 } from "lucide-react"`), so only the icons used are bundled. No other icon set,
no hand-drawn SVG, and no emoji or symbol glyphs standing in for icons (UX-31).

- **An icon-only button is an `IconButton`** (`icon`, `label`, optional `shortcut`). The label is
  its accessible name and its tooltip, shown on hover and keyboard focus. Use one only where
  UX-24 allows; otherwise use a `Button` with text.
- **A toggle with an icon** is a `ToggleButton` with the icon as its child and an `aria-label`.
- **Icons are decorative:** `aria-hidden`, with the name on the control (UX-36). They draw in the
  text colour (`currentColor`), so they follow the tokens and dark mode with no colour of their
  own.
- **Size:** `size-5` (20px) inside a control, with `shrink-0` so a long label never squeezes it.

## Busy text

**`ThinkingMark`** is a sparkle with two smaller ones beside it, after a line of text that says what
the app is busy with, such as "Thinking about your move…" above the board (UX-11). It is 1em tall, in
the text's colour, and hidden from screen readers, as the text is the status. The main sparkle rocks
and breathes and the small ones twinkle, each in its own time; under reduced motion they only fade,
slowly (UX-26).

Render it for as long as the text shows, with `shown` false until the wait has lasted 500ms
(`useLasting` in `lib/`): its space is kept from the start, so nothing moves when it fades in
(UX-27). Give `useLasting` one boolean for the whole wait, not the text, so a change of words doesn't
start the count again. Put the text and the mark in a `flex items-center` row, so the mark never wraps
onto a line of its own. A button's wait is `isPending`, and content on its way is a skeleton.

## Secrets and long lists

- **`SecretField`** is a field for a secret that isn't a password to remember, such as an API key:
  dots, with a show/hide `ToggleButton` at its end. It only ever shows what was typed in this
  session, never a saved value (a saved secret is never sent to the browser: show that it is saved
  and its last few characters, with Replace and Remove). The toggle's name stays the same and its
  state is `aria-pressed` (a toggle's name shouldn't change with its state). `autocomplete="off"`:
  `new-password` makes browsers offer to generate and save it. A placeholder is an example of the
  form, never something that looks saved.
- **A typed secret only leaves the browser on an explicit press** (Save, Test connection, Load
  models), and only to the address it was typed for; a blur, a provider change or a load on mount
  never sends it, and changing the address clears it with a note. The instance settings page keeps
  this in pure, unit-tested functions (`canAutoList`, `keepKeyFor`, `sendableForm` in
  `lib/instance-settings.ts`).
- **`SearchableSelect`** is one choice from a long list of names (UX-56): typing filters, the arrow
  keys move through it, and what is typed is never the value. The list is virtualised with fixed
  44px rows, and a value that isn't in the list is kept and shown first, not blanked. A name not
  in the list goes through its last entry, "Other...", which the caller turns into a plain text
  field. React Aria keys must stay plain text (no control characters).

## Skeletons

Content on its way is a skeleton shaped like it (UX-11, UX-27), from `ui/Skeleton`:

- **`Skeleton`** is the live region (`role="status"`) with its label read out once
  (`m.loading()`, or what is loading when that says more), and the bars hidden from screen
  readers. It adds no space of its own, so the bars' margins meet the page's as the content's would.
- **`SkeletonText`** is one line of text to come, exactly one line box tall: give it the real
  text's size and leading classes (`text-sm`, `font-serif text-read`) and margins, and a width.
- **`SkeletonBlock`** is anything else: a board's square, a button. **`SkeletonLine`** is a bare
  bar for a stack spaced by a gap (the coach's box).
- **Lists:** `ActionListSkeleton` and `DisclosureSkeleton` (in `ui/`) draw rows in the same boxes
  as the real ones. **Game screens:** `GameLayoutSkeleton` is `GameLayout` with the board (and
  its status line) as bars; each screen gives it its own `under` and panel.

Write a page's skeleton next to the component it mirrors, rendered where the data is missing
(`!data && !error`), and share the real component's layout classes with it as constants rather
than copying them. No Suspense, and no generic loading wrapper.

## Tokens

The theme lives in `apps/web/src/theme.css`, in Tailwind's `@theme` block. Each token is
defined once and given its dark value once, under `@variant dark`, so components never need
`dark:` for colour. If a colour is missing, add a token rather than reaching for `dark:`. The
`dark` variant is the player's theme (UX-111): `data-theme="dark"` on the root when they chose
Dark, the device's `prefers-color-scheme` when they chose System (no `data-theme`). Never write
`@media (prefers-color-scheme: dark)` for a colour: it ignores the player's choice. A chosen
light theme is the defaults. The landing page (`apps/web/landing/landing.css`) is plain CSS
with no variant, so it repeats its dark values for the two cases.

The look is an annotated chess book: ink on paper for the chrome, a serif for what the player
reads and a sans for what they press (UX-110), the board as a printed diagram, and rules and
space, not shadows, to set things apart. Colour is kept for what moves mean (the player's
mistake, a missed chance, the better move, the coach) and, on a chart, how a game ended, so a
colour on screen always says something.

Tailwind's default colour palette is removed (`--color-*: initial`): `bg-red-500` does not
exist, and lint rejects arbitrary colours (`bg-[#b42318]`). Use these:

| Token                                       | Use                                                                         |
| :------------------------------------------ | :-------------------------------------------------------------------------- |
| `canvas`                                    | Page background                                                             |
| `surface`                                   | Panels, cards, controls at rest                                             |
| `surface-muted`                             | One neutral step from `surface`: hover on rows (UX-8), hints, zebra rows    |
| `fg`                                        | Body text                                                                   |
| `fg-muted`                                  | Secondary text, on neutral surfaces only (UX-47)                            |
| `border`                                    | Dividers and control outlines                                               |
| `primary`, `on-primary`                     | Ink: the view's one main action (UX-12), selected states, the player's turn |
| `critical`, `on-critical`                   | Destructive actions (UX-15)                                                 |
| `warning`, `warning-subtle`                 | Errors and consequences of a mistake                                        |
| `success`, `success-subtle`                 | The better move, good outcomes, the AI coach and its notes                  |
| `chance`, `chance-subtle`                   | Missed chances: a teaching concept, not a status, so it keeps its name      |
| `result-won`, `result-lost`, `result-drawn` | How a game ended, on a chart's marks and their key only (UX-131)            |
| `*-hover`, `*-pressed` (on fills)           | Hover and pressed fills: darker in light, lighter in dark (UX-46)           |

"Secondary" is a button variant (a `surface` fill with a `border`), not a colour.

- **Text on a fill** uses `fg` or the fill's own colour, never `fg-muted` (UX-47). On
  `primary` and `critical` fills use `on-primary` and `on-critical`.
- **Primary is not a meaning.** It is ink, the colour of the chrome. Never use it for good or
  bad: a better move or the coach is `success`, a mistake `warning`, a missed chance `chance`.
- **A game's result has its own colours**, `result-*`, apart from what a move means: never use them
  for a move, a status or text, nor `success` or `critical` for a result. They differ in lightness
  as well as hue (a win lightest, a draw between, a loss darkest, in both themes), so they can be
  told apart without seeing red and green, and each has at least 3:1 on `canvas` and `surface`. In
  forced colours they become system colours.
- **The board's theme** is plain CSS variables in `theme.css` (`--sq-*` for squares and marks,
  `--arrow-*` for arrows), light and dark (`@variant dark`). Only the board uses them, so they are not Tailwind
  colours. Callers give an arrow a kind (`ArrowKind`: `yours`, `better`, `move`), never a
  colour; `Board` reads the colour from the variables. A second board theme is the same
  variables under `:root[data-board="name"]`: nothing in the components changes.
- **Radius and shadow** are semantic too: `rounded-inline` (a mark or a chip in text),
  `rounded-control` (buttons, inputs), `rounded-panel` (panels, dialogs, menus).
  `rounded-full` is for circles. `shadow-panel` and `shadow-drawer` are only for what floats
  over the page (menus, popovers, dialogs, toasts, the drawer, a slider's thumb); a panel in the
  page gets a rule or a tinted fill instead.
- **Fonts** are two families, self-hosted from `@fontsource-variable` (weight axis only):
  Source Sans 3 (`font-sans`, the default) and Source Serif 4 (`font-serif`). Headings are
  serif from `theme.css`; reading text (a lesson's principle, the coach's explanation, the
  focus on the progress page) opts in with `font-serif text-read`, the reading size a step up
  from the body. A small label above a section stays in the sans. Both stacks start with
  `Figurines`, a 2 KB cut of Noto Sans Symbols 2 holding only ♔♕♖♗♘ (`src/fonts/`), so notation
  looks the same in either face. Each family has a metric-matched local fallback, so text
  doesn't move when the font arrives (UX-27). A new font goes on the Licences page.
- **Spacing and type** use Tailwind's default scales. Prefer the scale to arbitrary values.

## Library strings and locale

React Aria has a few strings of its own, mostly for screen readers ("Dismiss", "Clear
search"), translated for its supported locales. `main.tsx` wraps the app in
`<I18nProvider locale={getLocale()}>`, so they follow the player's locale. These strings are one
of UX-32's two exceptions. When we ship a locale React Aria doesn't cover, or one of its strings
reads wrong, pass our own label from the catalogue through the component's label prop.

`@react-aria/optimize-locales-plugin` in `vite.config.ts` drops the languages we don't ship from
the bundle. It reads them from `project.inlang/settings.json`, so a new locale needs no change
there.

## Migration

`apps/web/src/styles.css` holds the styles from before D15, in a cascade layer below Tailwind's
utilities. Don't add rules to it. When you change a screen, move what you touch to primitives and
utilities and delete the rules it no longer needs. Every control already comes from `ui/`;
what's left in `styles.css` is feature layout and content styling. Tailwind's base reset
(preflight) is switched on in the same change that deletes the last of it, so until then a
primitive sets every property it relies on, including the background and border of a
`<button>`.
