// The art conversions against the build's own output for the game's art: every Pokémon's palette,
// front frames, tilemap, bitmasks and frames, back, icon and footprint. Needs a built crystal-crunch
// checkout (CRUNCH_DIR, by default crystal_for_friends/CrystalShireEngine-core beside this
// repository); skipped without one.

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { backTiles, footprintTiles, front, iconTiles, packColor, picPalette } from "../src/core/gfx.ts";
import { compressLiteral, decompress, literalSize } from "../src/core/lz.ts";
import { decodePng } from "../src/core/png.ts";

const CRUNCH = process.env.CRUNCH_DIR ?? resolve(import.meta.dirname, "../../crystal_for_friends/CrystalShireEngine-core");
const built = existsSync(join(CRUNCH, "gfx/pokemon/bulbasaur/front.animated.2bpp"));
const skip = built ? false : `no built crystal-crunch at ${CRUNCH}`;

const bytes = (path: string) => new Uint8Array(readFileSync(path));
const png = (path: string) => decodePng(bytes(path));

// Folders whose pics take their colors from another palette, or whose palette is sorted the other
// way round (both set in the Makefile, which a pack can't do)
const OTHER_PALETTE = /^(egg|egg_elekid|unown_.*|weezing_rocket|golbat_rocket)$/;
const makefile = built ? readFileSync(join(CRUNCH, "Makefile"), "utf8") : "";
const REVERSED = new Set([...makefile.matchAll(/^gfx\/pokemon\/(\w+)\/normal\.gbcpal: tools\/gbcpal \+= --reverse/gm)].map((m) => m[1]!));

function asmBytes(path: string): number[][] {
	// Each labelled block's db bytes, in order: a bitmask.asm's "; n" blocks, a frames.asm's frames
	const blocks: number[][] = [];
	for (const line of readFileSync(path, "utf8").split("\n")) {
		if (/^; \d+/.test(line) || /^\.frame\d+/.test(line)) blocks.push([]);
		const m = line.match(/^\tdb (.*?)(?:;.*)?$/);
		if (!m) continue;
		for (const v of m[1]!.split(",").map((s) => s.trim())) {
			blocks.at(-1)!.push(v.startsWith("%") ? parseInt(v.slice(1), 2) : parseInt(v.slice(1), 16));
		}
	}
	return blocks;
}

test("pics: palettes, front frames, tilemaps, bitmasks, frames and backs match the build", { skip }, () => {
	const dir = join(CRUNCH, "gfx/pokemon");
	let checked = 0;
	for (const name of readdirSync(dir)) {
		const at = (f: string) => join(dir, name, f);
		// A form folder without its own palette takes its species' (set in the Makefile)
		if (!existsSync(at("front.animated.tilemap")) || !existsSync(at("back.2bpp")) || !existsSync(at("normal.gbcpal"))) continue;
		const f = png(at("front.png"));
		const b = png(at("back.png"));
		const palette = OTHER_PALETTE.test(name) || REVERSED.has(name) ? undefined : picPalette([f, b]);
		if (!palette) continue;
		const gbcpal = bytes(at("normal.gbcpal"));
		assert.deepEqual(palette.map(packColor), [0, 1, 2, 3].map((i) => gbcpal[i * 2]! | (gbcpal[i * 2 + 1]! << 8)), `${name} palette`);

		const made = front(f, palette);
		assert.deepEqual(made.graphics, bytes(at("front.animated.2bpp")), `${name} front`);
		assert.deepEqual(made.tilemap, bytes(at("front.animated.tilemap")), `${name} tilemap`);
		const masks = asmBytes(at("bitmask.asm"));
		assert.deepEqual(made.bitmasks.map((m) => [...m]), masks, `${name} bitmasks`);
		const frames = asmBytes(at("frames.asm"));
		assert.deepEqual(made.frames.map((fr) => [fr.bitmask, ...fr.tiles]), frames, `${name} frames`);
		assert.deepEqual(backTiles(b, palette), bytes(at("back.2bpp")), `${name} back`);
		checked++;
	}
	assert.ok(checked >= 280, `only ${checked} pics checked`);
});

test("icons match the build", { skip }, () => {
	const dir = join(CRUNCH, "gfx/icons");
	let checked = 0;
	for (const name of readdirSync(dir).filter((n) => n.endsWith(".png"))) {
		const twobpp = join(dir, name.replace(/\.png$/, ".2bpp"));
		if (!existsSync(twobpp)) continue;
		const image = png(join(dir, name));
		if (image.width !== 16 || image.height !== 32) continue;
		assert.deepEqual(iconTiles(image), bytes(twobpp), name);
		checked++;
	}
	assert.ok(checked > 250, `only ${checked} icons checked`);
});

test("footprints match the build", { skip }, () => {
	const dir = join(CRUNCH, "gfx/footprints");
	let checked = 0;
	for (const name of readdirSync(dir).filter((n) => n.endsWith(".png"))) {
		const onebpp = join(dir, name.replace(/\.png$/, ".1bpp"));
		if (!existsSync(onebpp)) continue;
		assert.deepEqual(footprintTiles(png(join(dir, name))), bytes(onebpp), name);
		checked++;
	}
	assert.ok(checked > 250, `only ${checked} footprints checked`);
});

test("literal-only LZ reads back as the game reads it, at the size the room is made for", () => {
	// The game keeps 9 bits of a long command's length, at most 512 bytes. Longer commands were once
	// written, and every pic over 512 bytes (a back pic, a front with frames) came out garbled; a
	// front of three frames (880 bytes) ran its pixels as commands and crashed the evolution into it.
	for (const n of [1, 32, 33, 512, 513, 576, 880, 1024, 1025, 2640]) {
		const data = Uint8Array.from({ length: n }, (_, i) => (i * 37) & 0xff);
		const packed = compressLiteral(data);
		assert.equal(packed.length, literalSize(n));
		assert.deepEqual(decompress(packed), data);
		for (let at = 0; packed[at] !== 0xff; ) {
			const length = (((packed[at]! & 1) << 8) | packed[at + 1]!) + 1;
			assert.equal(packed[at]! & 0b10, 0, "no length bit the game ignores");
			at += 2 + length;
		}
	}
	assert.equal(literalSize(165 * 16), 2653, "the front room (INJECTOR_FRONT_ROOM)");
	assert.equal(literalSize(6 * 6 * 16), 581, "the back room (INJECTOR_BACK_ROOM)");
});

test("the build's own compressed pics read back as their tiles", { skip }, () => {
	const at = (f: string) => join(CRUNCH, "gfx/pokemon/moltres", f);
	assert.deepEqual(decompress(bytes(at("front.animated.2bpp.lz"))), bytes(at("front.animated.2bpp")));
});
