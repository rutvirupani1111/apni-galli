// MapLibre GL JS v6 parses tiles in a module worker that the bundler never sees, so the page has to tell it
// where the worker lives (setWorkerUrl in components/map/load.ts). This route copies the worker out of the
// installed package once, at build time (force-static), and serves it from this origin: no CDN, no copy in git,
// and it always matches the installed maplibre-gl version.
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const dynamic = "force-static";

export async function GET() {
  const src = await readFile(join(process.cwd(), "node_modules", "maplibre-gl", "dist", "maplibre-gl-worker.mjs"), "utf8");
  // the source map is not shipped, so do not point browsers at it
  const body = src.replace(/\n\/\/# sourceMappingURL=\S+\s*$/, "\n");
  return new Response(body, {
    headers: {
      "content-type": "text/javascript; charset=utf-8",
      // the page asks for /map/worker.mjs?v=<maplibre version>, so a new version is a new URL
      "cache-control": "public, max-age=31536000, immutable",
    },
  });
}
