// A development copy for the Crystal Tool Suite launcher: serves the built page (npm run build) on
// the launcher's PORT. The page needs nothing from a server; this only hands it its files, as
// GitHub Pages does for everyone else.

import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const PORT = Number(process.env.PORT ?? 5188);
const DIST = fileURLToPath(new URL("../web/dist", import.meta.url));
const TYPES: Record<string, string> = {
	".html": "text/html; charset=utf-8",
	".js": "text/javascript",
	".css": "text/css",
	".json": "application/json",
	".png": "image/png",
	".svg": "image/svg+xml",
	".woff2": "font/woff2",
};

createServer((req, res) => {
	const path = decodeURIComponent(new URL(req.url ?? "/", "http://localhost").pathname);
	let file = normalize(join(DIST, path));
	if (file !== DIST && !file.startsWith(DIST + sep)) return res.writeHead(403).end();
	if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
	if (!existsSync(file)) {
		const missing = path === "/" ? "The page isn't built yet: run npm run build." : "Not found";
		return res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end(missing);
	}
	res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" });
	res.end(readFileSync(file));
}).listen(PORT, "127.0.0.1", () => console.log(`Crystal Crunch Starter Injector: http://localhost:${PORT}/`));
