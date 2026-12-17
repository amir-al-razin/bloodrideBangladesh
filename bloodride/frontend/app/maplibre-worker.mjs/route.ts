import { readFile } from "node:fs/promises";
import path from "node:path";

export async function GET() {
  const workerPath = path.join(
    process.cwd(),
    "node_modules",
    "maplibre-gl",
    "dist",
    "maplibre-gl-worker.mjs",
  );
  const body = await readFile(workerPath, "utf8");
  return new Response(body, {
    headers: {
      "Content-Type": "text/javascript; charset=utf-8",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
