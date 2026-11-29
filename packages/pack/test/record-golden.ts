/** Records golden.json (see golden.ts). */

import { writeFileSync } from "node:fs";
import { GOLDEN, goldenRow } from "./golden.ts";
import { POSITION_SETS } from "./positions.ts";

const rows = POSITION_SETS.flatMap(({ fens }) => fens).map(goldenRow);
writeFileSync(GOLDEN, `${JSON.stringify(rows, null, 0).replaceAll("},{", "},\n{")}\n`);
console.log(`recorded ${rows.length} positions to ${GOLDEN}`);
