// The face check (src/features/id-cards/check-photo.ts) loads MediaPipe's WebAssembly from our own site, not a
// third-party CDN. The files are large and come with the package, so they are copied here after every install
// instead of being committed.
import { cpSync, mkdirSync, readdirSync } from "node:fs";

const from = new URL("../node_modules/@mediapipe/tasks-vision/wasm/", import.meta.url);
const to = new URL("../public/mediapipe/wasm/", import.meta.url);
mkdirSync(to, { recursive: true });
for (const name of readdirSync(from)) {
  if (name.startsWith("vision_wasm")) cpSync(new URL(name, from), new URL(name, to));
}
