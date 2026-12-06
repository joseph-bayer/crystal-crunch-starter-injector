// The injector's command line, for the tests and for anyone working on packs outside the page.
//
//   node src/cli/main.ts validate <pack folder or .zip> [--release 2.1.1]
//   node src/cli/main.ts preview  <pack folder or .zip> [--release 2.1.1] [-o sheet.html]
//   node src/cli/main.ts zip      <pack folder> [-o pack.zip]
//   node src/cli/main.ts inject   <pack folder or .zip> --rom <patched .gbc> [--release 2.1.1] [--map inject.json] [-o out.gbc]

import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { Game, type GameData } from "../core/game.ts";
import { inject, InjectError } from "../core/inject.ts";
import type { InjectionMap } from "../core/map.ts";
import { readZip, writeZip, type PackFiles } from "../core/pack.ts";
import { previewSheet } from "../core/preview.ts";
import { validatePack, type Problem } from "../core/validate.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const DEFAULT_RELEASE = "2.1.1";

export function loadGame(release = DEFAULT_RELEASE): Game {
	const file = join(ROOT, "data", release, "game.json");
	return new Game(JSON.parse(readFileSync(file, "utf8")) as GameData);
}

export function loadMap(release = DEFAULT_RELEASE, file?: string): InjectionMap {
	return JSON.parse(readFileSync(file ?? join(ROOT, "data", release, "inject.json"), "utf8")) as InjectionMap;
}

export function readPack(path: string): PackFiles {
	if (statSync(path).isFile()) return readZip(new Uint8Array(readFileSync(path)));
	const files: PackFiles = new Map();
	const walk = (dir: string) => {
		for (const name of readdirSync(dir)) {
			const full = join(dir, name);
			if (statSync(full).isDirectory()) walk(full);
			else files.set(relative(path, full).split(sep).join("/"), new Uint8Array(readFileSync(full)));
		}
	};
	walk(path);
	return files;
}

export function formatProblem(p: Problem): string {
	const where = p.file + (p.field ? ` ${p.field}` : "") + (p.line ? `:${p.line}` : "");
	const pixels = p.pixels?.length ? ` (at ${p.pixels.slice(0, 6).map((x) => `${x.x},${x.y}`).join(" ")}${p.pixels.length > 6 ? " ..." : ""})` : "";
	return `${where}: ${p.message}${pixels}`;
}

async function main(argv: string[]): Promise<number> {
	const [command, target, ...rest] = argv;
	const option = (flag: string) => {
		const i = rest.indexOf(flag);
		return i >= 0 ? rest[i + 1] : undefined;
	};
	if (!command || !target || !["validate", "preview", "zip", "inject"].includes(command)) {
		console.error("usage: main.ts validate|preview|zip|inject <pack folder or .zip> [--release 2.1.1] [-o out] [--rom in.gbc] [--map inject.json]");
		return 2;
	}
	const files = readPack(target);
	if (command === "inject") {
		const romPath = option("--rom");
		if (!romPath) {
			console.error("inject needs --rom <a patched Crystal Crunch ROM>");
			return 2;
		}
		const release = option("--release") ?? DEFAULT_RELEASE;
		try {
			const done = await inject(new Uint8Array(readFileSync(romPath)), loadMap(release, option("--map")), loadGame(release), files, release);
			const out = option("-o") ?? romPath.replace(/\.gbc$/, "") + ".injected.gbc";
			writeFileSync(out, done.rom);
			for (const s of done.slots) console.log(`${s.id} -> ${s.slot} (${s.index})`);
			console.log(`wrote ${out}`);
			return 0;
		} catch (e) {
			if (!(e instanceof InjectError)) throw e;
			console.error(e.message);
			return 1;
		}
	}
	if (command === "zip") {
		const out = option("-o") ?? `${basename(resolve(target))}.zip`;
		writeFileSync(out, writeZip(files));
		console.log(`wrote ${out}`);
		return 0;
	}
	const game = loadGame(option("--release"));
	const checked = validatePack(files, game);
	if (command === "preview") {
		const out = option("-o") ?? `${basename(resolve(target)).replace(/\.zip$/, "")}.preview.html`;
		writeFileSync(out, previewSheet(game, checked));
		console.log(`wrote ${out}`);
	}
	for (const p of checked.problems) console.log(formatProblem(p));
	if (command === "validate") console.log(checked.problems.length ? `${checked.problems.length} problem(s)` : "no problems");
	return checked.problems.length ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	process.exitCode = await main(process.argv.slice(2));
}
