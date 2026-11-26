// Shared test helpers: the 2.0 game data, the fixture packs, and art drawn to order.

import { zlibSync } from "fflate";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadGame, readPack } from "../src/cli/main.ts";
import { Game, type GameData } from "../src/core/game.ts";
import { paths, type PackFiles } from "../src/core/pack.ts";
import { encodePng } from "../src/core/png.ts";
import type { Problem } from "../src/core/validate.ts";

export type Rgb = [number, number, number];

export const ROOT = fileURLToPath(new URL("..", import.meta.url));
export const game = loadGame("2.0");

// The release's data with something changed, as a later release might have it.
export function gameWith(change: (data: GameData) => void): Game {
	const data = structuredClone(game.data);
	change(data);
	return new Game(data);
}

export function fixture(name: string): PackFiles {
	return readPack(join(ROOT, "fixtures", name));
}

export const WHITE: Rgb = [255, 255, 255];
export const BLACK: Rgb = [0, 0, 0];
export const LIGHT: Rgb = [200, 160, 120];
export const DARK: Rgb = [110, 80, 60];

// A picture filled by a function of the pixel.
export function draw(width: number, height: number, color: (x: number, y: number) => Rgb | "clear" | "soft"): Uint8Array {
	const rgba = new Uint8Array(width * height * 4);
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const c = color(x, y);
			const p = (y * width + x) * 4;
			if (c === "clear") continue;
			rgba.set(c === "soft" ? [0, 0, 0, 128] : [...c, 255], p);
		}
	}
	return encodePng({ width, height, rgba });
}

// A mon pic: white ground, a black outline and the two colors in bands.
export const pic = (width: number, height: number, colors: Rgb[] = [LIGHT, DARK]) =>
	draw(width, height, (x, y) => {
		const yy = y % width;
		if (x === 0 || yy === 0) return BLACK;
		if (x < width / 3) return WHITE;
		return colors[(x + yy) % colors.length]!;
	});

export const icon = () => draw(16, 32, (x, y) => [[255, 255, 255], [170, 170, 170], [85, 85, 85], [0, 0, 0]][(x + y) % 4] as Rgb);
export const footprint = () => draw(16, 16, (x, y) => ((x ^ y) & 1 ? BLACK : WHITE));

// Valid art for each species of a pack: a two-frame 40px front, a back, an icon and a footprint.
export function withArt(files: PackFiles, ids: string[]): PackFiles {
	const out = new Map(files);
	for (const id of ids) {
		out.set(paths.front(id), pic(40, 80));
		out.set(paths.back(id), pic(48, 48));
		out.set(paths.icon(id), icon());
		out.set(paths.footprint(id), footprint());
	}
	return out;
}

export function json(files: PackFiles, file: string): any {
	return JSON.parse(new TextDecoder().decode(files.get(file)!));
}

export function setJson(files: PackFiles, file: string, change: (v: any) => void): PackFiles {
	const out = new Map(files);
	const v = json(files, file);
	change(v);
	out.set(file, new TextEncoder().encode(JSON.stringify(v)));
	return out;
}

export function setText(files: PackFiles, file: string, text: string): PackFiles {
	const out = new Map(files);
	out.set(file, new TextEncoder().encode(text));
	return out;
}

export const show = (problems: Problem[]) => problems.map((p) => `${p.file} ${p.field ?? ""}${p.line ? `:${p.line}` : ""} ${p.message}`).join("\n");

// An indexed PNG at 2 bits a pixel, the way most of the game's own art is saved.
export function indexedPng(width: number, height: number, palette: Rgb[], index: (x: number, y: number) => number): Uint8Array {
	const stride = Math.ceil(width / 4);
	const raw = new Uint8Array((stride + 1) * height);
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) raw[y * (stride + 1) + 1 + (x >> 2)]! |= index(x, y) << (6 - 2 * (x & 3));
	}
	const header = new Uint8Array(13);
	new DataView(header.buffer).setUint32(0, width);
	new DataView(header.buffer).setUint32(4, height);
	header[8] = 2;
	header[9] = 3;
	return pngOf([["IHDR", header], ["PLTE", new Uint8Array(palette.flat())], ["IDAT", zlibSync(raw)], ["IEND", new Uint8Array(0)]]);
}

function pngOf(chunks: [string, Uint8Array][]): Uint8Array {
	const crcTable = Array.from({ length: 256 }, (_, n) => {
		let c = n;
		for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		return c >>> 0;
	});
	const parts: number[] = [137, 80, 78, 71, 13, 10, 26, 10];
	for (const [type, body] of chunks) {
		const name = [...type].map((ch) => ch.charCodeAt(0));
		const len = body.length;
		parts.push(len >>> 24, (len >> 16) & 255, (len >> 8) & 255, len & 255, ...name, ...body);
		let c = 0xffffffff;
		for (const b of [...name, ...body]) c = crcTable[(c ^ b) & 0xff]! ^ (c >>> 8);
		c = (c ^ 0xffffffff) >>> 0;
		parts.push(c >>> 24, (c >> 16) & 255, (c >> 8) & 255, c & 255);
	}
	return new Uint8Array(parts);
}
