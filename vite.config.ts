// The page: a static site for GitHub Pages. Each release's data (data/<release>/: game.json,
// inject.json and the game's art) is served from the repository's data/ folder while developing and
// copied beside the built page.

import { cpSync, createReadStream, existsSync, statSync } from "node:fs";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const DATA = join(ROOT, "data");
const OUT = join(ROOT, "web", "dist");
const TYPES: Record<string, string> = { ".json": "application/json", ".png": "image/png" };

function releaseData(): Plugin {
	return {
		name: "release-data",
		configureServer(server) {
			server.middlewares.use("/data", (req, res, next) => {
				const file = normalize(join(DATA, decodeURIComponent((req.url ?? "/").split("?")[0]!)));
				if (!file.startsWith(DATA + sep) || !existsSync(file) || !statSync(file).isFile()) return next();
				res.setHeader("content-type", TYPES[extname(file)] ?? "application/octet-stream");
				createReadStream(file).pipe(res);
			});
		},
		closeBundle() {
			cpSync(DATA, join(OUT, "data"), { recursive: true });
		},
	};
}

export default defineConfig({
	root: "web",
	base: "./",
	plugins: [react(), tailwindcss(), releaseData()],
	resolve: {
		alias: { "@": fileURLToPath(new URL("./web/src", import.meta.url)) },
	},
	build: {
		outDir: "dist",
		emptyOutDir: true,
	},
	server: {
		port: 5187,
		strictPort: true,
	},
});
