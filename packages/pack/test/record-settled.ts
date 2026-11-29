/** Records settled.json (see settled.ts). */

import { writeFileSync } from "node:fs";
import { POSITION_SETS } from "./positions.ts";
import { SETTLED, settledRow } from "./settled.ts";

const rows = POSITION_SETS.flatMap(({ fens }) => fens).map(settledRow);
writeFileSync(SETTLED, `${JSON.stringify(rows, null, 0).replaceAll("},{", "},\n{")}\n`);
console.log(`recorded ${rows.length} positions to ${SETTLED}`);
