# The opening registry

The opening registry holds a page for each opening the app explains: what it is, when to play
it, what it is good and bad at, what it sets you up for, how it commonly goes wrong for a
player of 600 to 1400, and what to do when the opponent plays it. Each entry is a YAML file in
`openings/`, named after its id (`openings/italian.yaml`); the loader is in `packages/pack`
(`loadOpeningRegistry`).

Status: the format, the loader, 24 entries (the three seeds and the 21 other openings in the
picker) and a
public page for each in the web app (`/openings/:id`), which an opening's name links to where
the app shows one; words in an entry's text bound to a line of moves, seeded in the Ruy Lopez and
the Italian. The opening picker reading its openings from the registry and stored openings are
later changes.

**Why here.** An entry is content written as data, like a principle pack: YAML checked by a
Zod schema, published as JSON Schema with a test that keeps the two equal, refused with a
message when it is wrong, and loaded by a host that imports the files at build time. So it
follows the packs: the schema and loader sit beside the pack evaluator in `packages/pack`,
which already carries YAML, Zod and chess.js and stays platform-independent, and the files sit
beside `packs/` in a folder of their own, since an entry is not a pack (`packs/` holds only
files in the pack format).

## Format

The schema is `opening.schema.json` (JSON Schema, generated from the Zod schema in
`packages/pack/src/opening-schema.ts`; a test keeps them equal). Unknown keys are errors.

```yaml
id: sicilian # kebab-case, unique; the file is <id>.yaml
name: Sicilian Defense # the opening table's name for it, or the start of one
colour: black # the side the page is written for, and the board is shown from
match: [Sicilian Defense] # the starts of the table's names it is the page for (Matching)
moves: [e4, c5] # the line that defines it, in SAN from the standard start
lines: # optional: other lines its text is bound to, by name, in SAN from the standard start
  najdorf: [e4, c5, Nf3, d6, d4, cxd4, Nxd4, Nf6, Nc3, a6]
text: # by locale; en-GB is required
  en-GB:
    title: Sicilian Defence # what it is called in this locale
    idea: … # one line, as the opening picker shows it
    what: … # what it is
    when: … # when to play it, and who it suits
    strong: … # what it is good at
    weak: … # what it is bad at
    sets_up: … # typical plans, pawn breaks and where the pieces go
    mistakes: … # how it commonly goes wrong at 600 to 1400
    against: … # if the opponent plays it: what they aim for, what to hold on to
principles: # optional; may be empty
  - principle: centre # one of the host's principles
    why: { en-GB: … } # one line, by locale
related: [] # optional: other entries' ids
sources: # at least one
  - title: Sicilian Defence
    author: … # optional
    url: https://… # https only
    accessed: 2026-12-09 # the day it was read for the entry
review: # internal, never shown
  status: drafted # or checked, which needs checked_by
  unverified: [] # claims in the text that no source backs, a short phrase each
```

### Text

A section is a short paragraph or a list of short items, plain text with one markup only: words
bound to a line of moves (below). The host shows everything else as text, never as HTML or
other markup, as it does a rule's text (`rules.md`, Text). No em dashes and no emoji
(`docs/design/ux-principles.md`, Copy), and terms are explained where they are first used.
A locale has every section or is left out: a host shows the player's locale where the entry
has it and falls back to en-GB, the whole page at once, so a page never mixes two. So that a
principle's `why` falls back with the page, it is in exactly the text's locales: every locale
the text has, and no other. A string may not be only spaces.

### Text bound to a line

The idea and the sections can bind words to a line of moves, so a reader can see on a board the
position the words describe and step back through how it got there:

```yaml
lines:
  two-knights: [e4, e5, Nf3, Nc6, Bc4, Nf6, Ng5, d5, exd5]
text:
  en-GB:
    what: >-
      {The bishop on c4 looks at f7, a pawn that only Black's king defends|main}. …
    against: >-
      … After {3...Nf6 4.Ng5|two-knights@7}, which attacks f7, defend with 4...d5. …
```

- `{words|line}` binds `words` to the position at the end of `line`; `{words|line@ply}` to the
  position after its first `ply` moves (plies), from 1 to the line's length, so one line serves
  every step it passes through. The words are what the reader sees; the rest is markup.
- `line` is `main`, the entry's own `moves`, or a name in `lines`. A line is SAN from the
  standard start, as `moves` is, and the loader plays it with chess.js, strictly, refusing the
  entry at its first move that isn't legal SAN there, naming the line and the move. Names are
  kebab-case and unique (a YAML map can't hold a key twice), and `main` is reserved.
- Spans don't nest, and a span holds no other markup. Its words aren't empty and don't start or
  end with a space, as a span is shown with a background on hover. They may hold a `|`: the
  last one ends them.
- `{{` and `}}` are a literal brace. Outside the idea and the sections (a title, a principle's
  `why`) the text is plain and braces are themselves.
- YAML reads a plain scalar that starts with `{` as a map, so an item that starts with a span is
  quoted, or written as a block (`>-`).
- Only the author binds words, a line at a time, and each must say what its board shows. Nothing
  is ever bound by guessing (no LLM, no matching of moves in prose): unmarked text stays plain.

Each locale binds its own words: a locale other than en-GB repeats the markup round its own
words, to the entry's lines (they are the same in every locale), and the loader refuses a span in
any locale that names a line the entry doesn't have. A section's and an idea's limits, and the
check for em dashes and emoji, count only the words a reader sees, not the markup.

The loaded entry (`OpeningPage`) gives the host the text three ways, so it never reads markup:

- `text`: by locale, every string as plain text, the words of each span without the markup.
  What shows the text without a board uses it: the title, the related entries' titles.
- `segments`: by locale, the idea as a list of segments, and each section as
  `{ kind: "paragraph", segments }` or `{ kind: "list", items }`, an item a list of segments. A
  segment is `{ text }`, plain text, or `{ span, line, ply }`, words bound to the position after
  `ply` moves of `line` (the whole line when the markup gave no ply).
- `lines`: by name, `main` included, each line in `san` and in `uci`.

The web page shows a span as one button: the words as they are, then a small board icon, the
popover of a line of moves opened on the position after `ply`, with the line's moves listed
under the board (`docs/design/ux-principles.md`, UX-114). The opening picker's idea, which
comes from the message catalogue, is plain text.

The text is not in the app's message catalogue, which is compiled into the app; UX-32 allows
registry text beside pack text, shown as plain text only.

`name` is the table's, in English with US spelling (the review shows the table's names);
`title` is what the player's locale calls it ("Sicilian Defence" in en-GB).

### Principles and related entries

`principles` links a page to principles of the curriculum it genuinely teaches, each with a
line on why. It is optional, and a page with none is valid: an opening is not filed under a
principle. The loader is given the host's principles and refuses any other, and the same one
twice. `related` names other entries freely; each must exist, not be the entry itself and be
named once.

### Sources and review

Every entry cites at least one source it was written from, with the day it was read, and no
URL twice. The loader doesn't compare that day with the clock: it runs on a player's device,
whose clock may be wrong, and a wrong clock mustn't refuse the registry. `checkOpeningDates`
refuses a source read after the day it is given, and a day that isn't one; a host's tests run
it on the entries they ship with the real date, as they run `checkOpeningNames`. Text a
source doesn't back is listed in `review.unverified` until it is checked or removed. `status`
is `drafted` until someone has checked the text against its sources, when it is `checked`
with their name in `checked_by`. The review block is for authors and is never shown.

## Matching

A game's opening is named by the opening table (`identifyOpening`, `architecture.md` §5.1).
`findOpeningPage(name)` finds the page for that name: the entry with a `match` prefix the name
starts with, the longest such prefix winning, so a page for "Sicilian Defense: Najdorf
Variation" would win over "Sicilian Defense" for a Najdorf. A prefix starts a name when it is
all of it, or when the name goes on after it with a space, a colon or a comma: "Queen's Gambit"
starts "Queen's Gambit Declined", but "Sicilian Defense" doesn't start "Sicilian Defenses".
A prefix has no spaces at its start or end, and neither one entry nor two may list the same
prefix twice. Matching doesn't look at the player's colour: a
page has a section for when the opponent plays the opening.

The loader doesn't hold the table, which is large and loaded on its own. `checkOpeningNames`
refuses an entry whose `name` or a `match` prefix starts no name in the table; a host's tests
run it on the entries it ships, as they run a pack's examples, and check that each entry's
`moves` reach a name its page is found for (`packages/pack/test/openings.test.ts`).

## Limits

An entry over a limit is refused (`packages/pack/src/limits.ts`, `OPENING_LIMITS`): 32 KB of
source; 64 characters an id; 120 characters a name, a `match` prefix or a title; 8 prefixes;
24 moves; 12 lines besides `main`, of 30 moves each, and 64 characters a line's name; 160
characters an idea or a principle's `why`; 600 characters a section, a list's items counted
together, and 8 items a list (an idea's and a section's counting only the words a reader sees); 16 locales; 8 principles; 16 related entries; 12
sources; 32 unverified claims of 300 characters. A section's characters are Unicode code
points; the other limits count UTF-16 code units, as JavaScript's string length does, which is
the same for text in the BMP and two for a character outside it.

## Errors

The loader refuses an entry with `invalid_opening` (a `PackError`), naming the entry and what
is wrong. Until an entry has passed the schema it is named by its place among the sources the
host passed (`entry 2`), with its id beside it if the id is good (`entry 2 (sicilian)`); after
that, by its id. What is wrong: YAML that doesn't parse, the schema (each failing field and
where it is), an illegal move (in `moves` or in a line, naming the line), a line called `main`,
markup that doesn't read (a brace with no partner, a span inside a span, a span with no words,
no line or a ply that isn't a number), a span naming a line the entry doesn't have or a ply off
its line (each naming the entry, the locale, the section and the span), an em dash or an emoji, an unknown principle or related id, a
`why` in other locales than the text's, the same prefix, principle, related id or source URL
twice in one entry, two entries with one id or one `match` prefix, (from `checkOpeningNames`)
a name the table doesn't have, or (from `checkOpeningDates`) a source read after the day it is
given.
