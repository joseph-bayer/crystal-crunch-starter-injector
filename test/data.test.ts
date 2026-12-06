// Every release under data/: a release stores only the art that changed, and points at earlier
// releases' folders for the rest, so none of those may go missing.

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { artPath, defaultArtPath, Game, type GameArt, type GameData } from "../src/core/game.ts";
import { ROOT } from "./helpers.ts";

const releaseKey = (r: string) => r.split(".").map(Number);
const before = (a: string, b: string) => {
	const [x, y] = [releaseKey(a), releaseKey(b)];
	for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0);
	return false;
};

const releases = readdirSync(join(ROOT, "data")).filter((r) => existsSync(join(ROOT, "data", r, "game.json")));

for (const release of releases) {
	describe(`release ${release}`, () => {
		const data = JSON.parse(readFileSync(join(ROOT, "data", release, "game.json"), "utf8")) as GameData;
		const files: string[] = [defaultArtPath(data, release, "footprint")];
		for (const s of data.species) {
			for (const art of [s.art, ...Object.values(s.formArt ?? {})] as GameArt[]) {
				for (const file of ["front", "back", "icon"] as const) {
					const path = artPath(release, art, file);
					if (path) files.push(path);
				}
			}
		}

		test("loads", () => {
			new Game(data);
		});

		test("every art file it points at exists", () => {
			const missing = files.filter((f) => !existsSync(join(ROOT, "data", f)));
			assert.deepEqual(missing, []);
		});

		test("its art is its own or an earlier release's, never a later one's", () => {
			const later = files.filter((f) => {
				const owner = f.split("/")[0]!;
				return owner !== release && !before(owner, release);
			});
			assert.deepEqual(later, []);
		});
	});
}

test("the release numbers compare by number", () => {
	assert.ok(before("2.9", "2.10"));
	assert.ok(before("2.0", "2.1"));
	assert.ok(!before("2.1", "2.1"));
	assert.ok(!before("3.0", "2.10"));
});
