// Draws the fixtures' placeholder art: a plain blob in each species' two colors, so the fixture
// packs are complete until real sprites replace them. Run from the repository root:
//   node scripts/placeholder-art.ts

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { paths } from "../src/core/pack.ts";
import { encodePng } from "../src/core/png.ts";

type Rgb = [number, number, number];

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];

// Each fixture species: its pack, its front's width and animation frames (2 unless said), and its
// light and dark colors.
const SPECIES: { pack: string; id: string; width: number; frames?: number; light: Rgb; dark: Rgb }[] = [
	{ pack: "ralts-line", id: "ralts", width: 40, light: [168, 232, 160], dark: [64, 144, 96] },
	{ pack: "ralts-line", id: "kirlia", width: 40, light: [176, 240, 168], dark: [72, 152, 104] },
	{ pack: "ralts-line", id: "gardevoir", width: 48, light: [184, 240, 176], dark: [200, 64, 96] },
	{ pack: "ralts-line", id: "gallade", width: 48, light: [208, 216, 232], dark: [64, 144, 96] },
	{ pack: "mamoswine", id: "mamoswine", width: 56, light: [208, 168, 120], dark: [96, 64, 48] },
	// A front of four frames, over 512 bytes: a long command's most, which once crashed an evolution
	{ pack: "eevee-branch", id: "sylveon", width: 48, frames: 4, light: [248, 200, 216], dark: [96, 152, 216] },
	// A front of one frame at 40x40, 400 bytes: under one long command
	{ pack: "azurill-baby", id: "azurill", width: 40, frames: 1, light: [136, 184, 248], dark: [56, 96, 176] },
];

// How far each frame lifts the blob: the still pic, then frames that differ from it and each other
const LIFTS = [0, 2, 1, 3];

function image(width: number, height: number, color: (x: number, y: number) => Rgb): Uint8Array {
	const rgba = new Uint8Array(width * height * 4);
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) rgba.set([...color(x, y), 255], (y * width + x) * 4);
	}
	return encodePng({ width, height, rgba });
}

// A blob filling a square of side `size`: outlined, light above and dark below, with eyes if it faces
// the viewer. `lift` raises it, for the second animation frame.
function blob(size: number, light: Rgb, dark: Rgb, eyes: boolean, lift = 0) {
	const cx = (size - 1) / 2;
	const cy = size * 0.58 - lift;
	const rx = size * 0.36;
	const ry = size * 0.34;
	const inside = (x: number, y: number) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
	return (x: number, y: number): Rgb => {
		if (!inside(x, y)) return WHITE;
		if (!inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1)) return BLACK;
		if (eyes && Math.abs(y - (cy - ry * 0.25)) < size / 20 && Math.abs(Math.abs(x - cx) - rx * 0.35) < size / 20) return BLACK;
		return y > cy + ry * 0.3 ? dark : light;
	};
}

const gray = (v: number): Rgb => [v, v, v];

for (const s of SPECIES) {
	const out = (file: string, bytes: Uint8Array) => {
		const path = join(ROOT, "fixtures", s.pack, file);
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, bytes);
	};
	const w = s.width;
	// The frames stacked: still, then lifted.
	const frames = s.frames ?? 2;
	out(paths.front(s.id), image(w, w * frames, (x, y) => blob(w, s.light, s.dark, true, LIFTS[Math.floor(y / w)]!)(x, y % w)));
	out(paths.back(s.id), image(48, 48, blob(48, s.light, s.dark, false)));
	out(paths.icon(s.id), image(16, 32, (x, y) => {
		const c = blob(16, gray(170), gray(85), true, y < 16 ? 0 : 1)(x, y % 16);
		return c;
	}));
	out(paths.footprint(s.id), image(16, 16, (x, y) => {
		const pad = ((x - 7.5) / 4.5) ** 2 + ((y - 10) / 4) ** 2 <= 1;
		const toe = [3, 7.5, 12].some((tx) => (x - tx) ** 2 + (y - 3.5) ** 2 <= 3.2);
		return pad || toe ? BLACK : WHITE;
	}));
}

console.log(`drew placeholder art for ${SPECIES.map((s) => s.id).join(", ")}`);
