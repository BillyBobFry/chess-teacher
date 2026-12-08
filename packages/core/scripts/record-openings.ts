/** Records src/openings-data.ts from data/openings (see openings-source.ts). */

import { writeFileSync } from "node:fs";
import { OPENINGS_DATA, openingsSource } from "./openings-source.ts";

writeFileSync(OPENINGS_DATA, openingsSource());
console.log(`recorded ${OPENINGS_DATA}`);
