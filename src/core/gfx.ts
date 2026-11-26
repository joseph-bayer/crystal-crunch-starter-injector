// A pack's art as the game stores it, made the way the build makes it from the game's own PNGs:
// rgbgfx for the tiles, tools/gbcpal for a pic's palette, and tools/pokemon_animation_graphics and
// tools/pokemon_animation for a front's animation frames. The tests check each against the build's
// own output for the game's art.

import { luminance, type Rgb } from "./art.ts";
import type { Image } from "./png.ts";

export const TILE = 8;
export const TILE_SIZE = 16; // bytes, 2bpp
export type Color5 = [number, number, number]; // 0-31 a channel, as the Game Boy Color stores it

const WHITE: Color5 = [31, 31, 31];
const BLACK: Color5 = [0, 0, 0];

// The game's 5 bits a channel, as the validator compares colors (a fully clear pixel is white).
function pixel5(image: Image, x: number, y: number): Color5 {
	const p = (y * image.width + x) * 4;
	if (image.rgba[p + 3] === 0) return WHITE;
	return [image.rgba[p]! >> 3, image.rgba[p + 1]! >> 3, image.rgba[p + 2]! >> 3];
}

const same = (a: Color5, b: Color5) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

export function packColor(c: Color5): number {
	return c[0] | (c[1] << 5) | (c[2] << 10);
}

// A pic's palette, as tools/gbcpal merges a front's and back's: white, the lighter color, the darker
// color (the lighter again if there is only one), black.
export function picPalette(images: Image[]): [Color5, Color5, Color5, Color5] {
	const colors: Color5[] = [];
	for (const image of images) {
		for (let y = 0; y < image.height; y++) {
			for (let x = 0; x < image.width; x++) {
				const c = pixel5(image, x, y);
				if (!same(c, WHITE) && !same(c, BLACK) && !colors.some((d) => same(c, d))) colors.push(c);
			}
		}
	}
	if (colors.length > 2) throw new Error(`a pic has ${colors.length} colors besides white and black; it has room for 2`);
	colors.sort((a, b) => luminance(b as Rgb) - luminance(a as Rgb));
	return [WHITE, colors[0] ?? WHITE, colors[1] ?? colors[0] ?? BLACK, BLACK];
}

// Each pixel's color number in a palette.
function indexPixels(image: Image, palette: Color5[]): Uint8Array {
	const out = new Uint8Array(image.width * image.height);
	for (let y = 0; y < image.height; y++) {
		for (let x = 0; x < image.width; x++) {
			const c = pixel5(image, x, y);
			const i = palette.findIndex((p) => same(p, c));
			if (i < 0) throw new Error(`the pixel at ${x},${y} is a color the palette doesn't have`);
			out[y * image.width + x] = i;
		}
	}
	return out;
}

// An icon's grays as color numbers: white, light gray, dark gray, black.
function indexGrays(image: Image): Uint8Array {
	const out = new Uint8Array(image.width * image.height);
	for (let i = 0; i < out.length; i++) {
		const p = i * 4;
		const v = image.rgba[p + 3] === 0 ? 255 : image.rgba[p]!;
		out[i] = v >= 224 ? 0 : v >= 128 ? 1 : v >= 32 ? 2 : 3;
	}
	return out;
}

// One 8x8 tile at (tx, ty), 2bpp or 1bpp: a byte (or two) per row, the leftmost pixel in the top bit.
function tile(indices: Uint8Array, width: number, tx: number, ty: number, depth: 1 | 2): number[] {
	const out: number[] = [];
	for (let row = 0; row < TILE; row++) {
		let lo = 0, hi = 0;
		for (let col = 0; col < TILE; col++) {
			const v = indices[(ty * TILE + row) * width + tx * TILE + col]!;
			lo |= (v & 1) << (7 - col);
			hi |= ((v >> 1) & 1) << (7 - col);
		}
		out.push(lo);
		if (depth === 2) out.push(hi);
	}
	return out;
}

// Tiles in rows (rgbgfx's default) or in columns (its --columns, as pics are stored).
function tiles(indices: Uint8Array, width: number, height: number, columns: boolean, depth: 1 | 2 = 2): Uint8Array {
	const w = width / TILE, h = height / TILE;
	const out: number[] = [];
	if (columns) for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) out.push(...tile(indices, width, x, y, depth));
	else for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.push(...tile(indices, width, x, y, depth));
	return Uint8Array.from(out);
}

export function backTiles(back: Image, palette: Color5[]): Uint8Array {
	return tiles(indexPixels(back, palette), back.width, back.height, true);
}

export function iconTiles(icon: Image): Uint8Array {
	return tiles(indexGrays(icon), icon.width, icon.height, false);
}

// Black is 1, white 0.
export function footprintTiles(footprint: Image): Uint8Array {
	const indices = indexGrays(footprint).map((v) => (v >= 2 ? 1 : 0));
	return tiles(indices, footprint.width, footprint.height, false, 1);
}

// The size byte of the base data: the front's width in tiles, in both nybbles.
export function dimensions(front: Image): number {
	const w = front.width / TILE;
	return (w << 4) | w;
}

export interface Front {
	graphics: Uint8Array; // the still pic's tiles, then each new tile its other frames bring
	tilemap: Uint8Array; // each frame's tiles, as numbers into graphics
	frameCount: number; // the still pic and its animation frames
	bitmasks: Uint8Array[]; // which of a frame's tiles change, one bit each, shared between frames
	frames: { bitmask: number; tiles: number[] }[]; // each animation frame: its bitmask and new tiles
}

// A front: its frames stacked below the still pic, each stored a column at a time.
export function front(image: Image, palette: Color5[]): Front {
	const w = image.width / TILE;
	const perFrame = w * w;
	const frameCount = image.height / image.width;
	const indices = indexPixels(image, palette);
	const all: Uint8Array[] = [];
	for (let f = 0; f < frameCount; f++) {
		for (let x = 0; x < w; x++) {
			for (let y = 0; y < w; y++) all.push(Uint8Array.from(tile(indices, image.width, x, f * w + y, 2)));
		}
	}
	const equal = (a: Uint8Array, b: Uint8Array) => a.every((v, i) => v === b[i]);
	// Where a tile already is: the same spot in the still pic if it matches, else the first match.
	const find = (t: Uint8Array, list: Uint8Array[], count: number, preferred: number) => {
		if (preferred < count && equal(t, list[preferred]!)) return preferred;
		for (let i = 0; i < count; i++) if (equal(t, list[i]!)) return i;
		return -1;
	};

	const graphics = all.slice(0, perFrame);
	for (let i = perFrame; i < all.length; i++) {
		if (find(all[i]!, graphics, graphics.length, i % perFrame) < 0) graphics.push(all[i]!);
	}
	const tilemap = new Uint8Array(all.length);
	let next = perFrame;
	for (let i = 0; i < all.length; i++) {
		if (i < perFrame) {
			tilemap[i] = i;
			continue;
		}
		const at = find(all[i]!, all, i, i % perFrame);
		tilemap[i] = at < 0 ? next++ : tilemap[at]!;
	}

	const bitmasks: Uint8Array[] = [];
	const frames: Front["frames"] = [];
	for (let f = 1; f < frameCount; f++) {
		const mask = new Uint8Array(Math.ceil(perFrame / 8));
		const changed: number[] = [];
		for (let j = 0; j < perFrame; j++) {
			if (tilemap[f * perFrame + j] !== tilemap[j]) {
				mask[j >> 3]! |= 1 << (j & 7);
				changed.push(tilemap[f * perFrame + j]!);
			}
		}
		let b = bitmasks.findIndex((m) => equal(m, mask));
		if (b < 0) b = bitmasks.push(mask) - 1;
		frames.push({ bitmask: b, tiles: changed });
	}

	const out = new Uint8Array(graphics.length * TILE_SIZE);
	graphics.forEach((t, i) => out.set(t, i * TILE_SIZE));
	return { graphics: out, tilemap, frameCount, bitmasks, frames };
}

// The frames block at `address`: a pointer to each animation frame, then each frame's bitmask
// number and the tiles it changes.
export function framesBlock(f: Front, address: number): Uint8Array {
	const out: number[] = [];
	let at = address + f.frames.length * 2;
	for (const frame of f.frames) {
		out.push(at & 0xff, at >> 8);
		at += 1 + frame.tiles.length;
	}
	for (const frame of f.frames) out.push(frame.bitmask, ...frame.tiles);
	return Uint8Array.from(out);
}

export function bitmasksBlock(f: Front): Uint8Array {
	const out: number[] = [];
	for (const m of f.bitmasks) out.push(...m);
	return Uint8Array.from(out);
}
