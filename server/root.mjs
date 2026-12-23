// The project's own folder, where .env, the data folder (.aster), the built pages (dist) and the scan viewer (.viewer) are.
// Every file that needs one of them asks here, so a file can move without starting to look in the wrong place.
import path from "node:path";
import { fileURLToPath } from "node:url";

export const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
