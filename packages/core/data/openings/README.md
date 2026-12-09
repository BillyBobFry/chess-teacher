# Opening names

`a.tsv` to `e.tsv` are Lichess's table of named chess openings (columns `eco`, `name`, `pgn`),
copied unchanged from <https://github.com/lichess-org/chess-openings>. They are dedicated to the
public domain under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/): no
attribution is required, though we give it here.

The core doesn't read them at run time. `packages/core/scripts/record-openings.ts` replays
every line and records the positions into `packages/core/src/openings-data.ts`, which a test
keeps in step with these files. To update the table, copy the new TSVs here and run:

```sh
pnpm exec tsx packages/core/scripts/record-openings.ts
```
