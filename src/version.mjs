import fs from "node:fs";

// The build fills these in; from source the version comes from package.json.
/* global __LIVE_QUIZ_VERSION__ */
export const PACKAGED = typeof __LIVE_QUIZ_VERSION__ !== "undefined";
export const VERSION = PACKAGED ? __LIVE_QUIZ_VERSION__ : JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
