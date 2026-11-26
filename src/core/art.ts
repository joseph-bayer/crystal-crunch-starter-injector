// The art checks: sizes, colors and transparency, each problem with the pixels it's about.

import type { Image } from "./png.ts";

export type Rgb = [number, number, number];

export interface Pixel {
	x: number;
	y: number;
}

export interface ArtProblem {
	message: string;
	pixels?: Pixel[];
	// Colors close enough to look the same, which likely should be one color.
	nearDuplicates?: [Rgb, Rgb][];
	// Colors almost black or almost white, each with the black or white it likely means.
	nearEdges?: [Rgb, Rgb][];
	// An icon's colors in its grays: every recoloring, to be made together.
	toGrays?: [Rgb, Rgb][];
}

// How many pixels a problem lists before it stops.
const MAX_PIXELS = 20;
// Colors this close (summed difference of the Game Boy's 0-31 channels) look the same on it.
const NEAR = 3;


// The game keeps 5 bits a channel, as the build's rgbgfx does: colors equal there are one color,
// so #fcfefc is white and #040204 black.
const key = (c: Rgb) => ((c[0] >> 3) << 10) | ((c[1] >> 3) << 5) | (c[2] >> 3);
const WHITE_KEY = 0x7fff;
const BLACK_KEY = 0;
export const luminance = (c: Rgb) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
export const hex = (c: Rgb) => "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");

// Every opaque color in the image (by the game's 5-bit colors, each shown as the first pixel's
// own color), most used first; and the pixels that aren't fully opaque.
export interface ColorCount {
	color: Rgb;
	count: number;
	first: Pixel;
}

// The picture with every fully clear pixel made white: a clear background is the white ground.
export function clearToWhite(image: Image): Image {
	const rgba = image.rgba.slice();
	for (let p = 0; p < rgba.length; p += 4) if (rgba[p + 3] === 0) rgba.set([255, 255, 255, 255], p);
	return { ...image, rgba };
}

export function colorsOf(image: Image): { colors: ColorCount[]; transparent: Pixel[] } {
	const counts = new Map<number, ColorCount>();
	const transparent: Pixel[] = [];
	for (let y = 0; y < image.height; y++) {
		for (let x = 0; x < image.width; x++) {
			const p = (y * image.width + x) * 4;
			if (image.rgba[p + 3] !== 255) {
				transparent.push({ x, y });
				continue;
			}
			const c: Rgb = [image.rgba[p]!, image.rgba[p + 1]!, image.rgba[p + 2]!];
			const k = key(c);
			const seen = counts.get(k);
			if (seen) seen.count++;
			else counts.set(k, { color: c, count: 1, first: { x, y } });
		}
	}
	return { colors: [...counts.values()].sort((a, b) => b.count - a.count), transparent };
}

function pixelsOf(image: Image, color: Rgb): Pixel[] {
	const k = key(color);
	const out: Pixel[] = [];
	for (let y = 0; y < image.height && out.length < MAX_PIXELS; y++) {
		for (let x = 0; x < image.width && out.length < MAX_PIXELS; x++) {
			const p = (y * image.width + x) * 4;
			if (image.rgba[p + 3] === 255 && key([image.rgba[p]!, image.rgba[p + 1]!, image.rgba[p + 2]!]) === k) out.push({ x, y });
		}
	}
	return out;
}

function nearDuplicates(colors: Rgb[]): [Rgb, Rgb][] {
	const pairs: [Rgb, Rgb][] = [];
	for (let i = 0; i < colors.length; i++) {
		for (let j = i + 1; j < colors.length; j++) {
			const a = colors[i]!;
			const b = colors[j]!;
			const d = [0, 1, 2].reduce((n, ch) => n + Math.abs((a[ch]! >> 3) - (b[ch]! >> 3)), 0);
			if (d <= NEAR) pairs.push([a, b]);
		}
	}
	return pairs;
}

// Colors this close to black or white (every one of the Game Boy's 0-31 channels within this of 0 or
// 31) are its own color there, but likely meant as black or white: #101010 for an outline, say.
const EDGE = 3;
const BLACK: Rgb = [0, 0, 0];
const WHITE: Rgb = [255, 255, 255];

function nearEdges(colors: Rgb[]): [Rgb, Rgb][] {
	return colors.flatMap((c): [Rgb, Rgb][] => {
		const gb = c.map((v) => v >> 3);
		if (gb.every((v) => v <= EDGE)) return [[c, BLACK]];
		if (gb.every((v) => v >= 31 - EDGE)) return [[c, WHITE]];
		return [];
	});
}

// What a problem's message adds for each almost-black or almost-white color.
const edgeNotes = (edges: [Rgb, Rgb][]) =>
	edges.map(([c, to]) => `; ${hex(c)} is almost ${to === BLACK ? "black" : "white"}, but the game's ${to === BLACK ? "black" : "white"} is ${hex(to)}`).join("");

const isWhite = (c: Rgb) => key(c) === WHITE_KEY;
const isBlack = (c: Rgb) => key(c) === BLACK_KEY;
export const sameColor = (a: Rgb, b: Rgb) => key(a) === key(b);

export function checkSize(image: Image, widths: number[], height: (w: number) => boolean, describe: string): ArtProblem[] {
	if (!widths.includes(image.width) || !height(image.width)) {
		return [{ message: `it's ${image.width}x${image.height}; ${describe}` }];
	}
	return [];
}

function checkOpaque(image: Image): ArtProblem[] {
	const { transparent } = colorsOf(image);
	if (!transparent.length) return [];
	return [{
		message: `${transparent.length} pixel${transparent.length === 1 ? " is" : "s are"} partly see-through, as soft edges are drawn; the Game Boy has no such pixels, so make each fully solid (or fully clear, which counts as white)`,
		pixels: transparent.slice(0, MAX_PIXELS),
	}];
}

// The colors other than white and black: a pic has room for two.
export function middleColors(image: Image): Rgb[] {
	return colorsOf(image).colors.map((c) => c.color).filter((c) => !isWhite(c) && !isBlack(c));
}

// A front or back pic: white, black and up to two colors of its own.
export function checkPicColors(image: Image): ArtProblem[] {
	const problems = checkOpaque(image);
	const middle = colorsOf(image).colors.filter((c) => !isWhite(c.color) && !isBlack(c.color));
	if (middle.length > 2) {
		const edges = nearEdges(middle.map((c) => c.color));
		// The almost-black or -white first, as those are likely the slip; else the rarest
		const marked = edges.length ? edges.map(([c]) => c) : middle.slice(2).map((c) => c.color);
		problems.push({
			message: `it has ${middle.length} colors besides white and black; a pic has room for 2 (${middle.map((c) => `${hex(c.color)} x${c.count}`).join(", ")})${edgeNotes(edges)}`,
			pixels: marked.flatMap((c) => pixelsOf(image, c)).slice(0, MAX_PIXELS),
			nearDuplicates: nearDuplicates(middle.map((c) => c.color)),
			nearEdges: edges,
		});
	}
	return problems;
}

// Front and back share one palette, so together they have room for two colors.
export function checkSharedColors(front: Image, back: Image): ArtProblem[] {
	const f = middleColors(front);
	const b = middleColors(back);
	const all = [...new Map([...f, ...b].map((c) => [key(c), c])).values()];
	if (f.length > 2 || b.length > 2 || all.length <= 2) return [];
	const extra = b.filter((c) => !f.some((d) => key(d) === key(c)));
	const edges = nearEdges(all);
	return [{
		message: `front and back share one palette, but the back uses ${extra.map(hex).join(", ")}, which the front doesn't${edgeNotes(edges)}`,
		pixels: extra.flatMap((c) => pixelsOf(back, c)).slice(0, MAX_PIXELS),
		nearDuplicates: nearDuplicates(all),
		nearEdges: edges,
	}];
}

const LIGHT_GRAY: Rgb = [170, 170, 170];
const DARK_GRAY: Rgb = [85, 85, 85];

// A colored icon in the icon's own shades, when it has the room: white (and almost white) stays white,
// black (and almost black) black, and of the other colors, at most two, the lighter becomes light gray
// and the darker dark gray. Each recoloring, made together; none if there are more than two others.
function grays(colors: Rgb[]): { toGrays?: [Rgb, Rgb][] } {
	const edges = nearEdges(colors);
	const others = colors.filter((c) => !isWhite(c) && !isBlack(c) && !edges.some(([e]) => sameColor(e, c)));
	if (others.length > 2) return {};
	const byLight = [...others].sort((a, b) => luminance(b) - luminance(a));
	const shades: Rgb[] = byLight.length === 2 ? [LIGHT_GRAY, DARK_GRAY] : byLight.length && luminance(byLight[0]!) >= 128 ? [LIGHT_GRAY] : [DARK_GRAY];
	const moves: [Rgb, Rgb][] = [...edges, ...byLight.map((c, i): [Rgb, Rgb] => [c, shades[i]!])];
	const changes = moves.filter(([from, to]) => !(from[0] === to[0] && from[1] === to[1] && from[2] === to[2]));
	return changes.length ? { toGrays: changes } : {};
}

// An icon: shades of gray, at most four. White is see-through; the two grays take the mon's colors.
export function checkIcon(image: Image): ArtProblem[] {
	const problems = checkOpaque(image);
	const { colors } = colorsOf(image);
	const notGray = colors.filter((c) => c.color[0] !== c.color[1] || c.color[1] !== c.color[2]);
	if (notGray.length) {
		const edges = nearEdges(notGray.map((c) => c.color));
		problems.push({
			message: `an icon is drawn in grays; it has ${notGray.map((c) => hex(c.color)).join(", ")}${edgeNotes(edges)}`,
			pixels: notGray.flatMap((c) => pixelsOf(image, c.color)).slice(0, MAX_PIXELS),
			nearEdges: edges,
			...grays(colors.map((c) => c.color)),
		});
	}
	if (colors.length > 4) {
		problems.push({
			message: `it has ${colors.length} shades; an icon has room for 4 (white, light gray, dark gray, black)`,
			pixels: colors.slice(4).flatMap((c) => pixelsOf(image, c.color)).slice(0, MAX_PIXELS),
			nearDuplicates: nearDuplicates(colors.map((c) => c.color)),
		});
	}
	return problems;
}

// A footprint: black and white only.
export function checkFootprint(image: Image): ArtProblem[] {
	const problems = checkOpaque(image);
	const other = colorsOf(image).colors.filter((c) => !isWhite(c.color) && !isBlack(c.color));
	if (other.length) {
		const edges = nearEdges(other.map((c) => c.color));
		problems.push({
			message: `a footprint is black and white only; it also has ${other.map((c) => hex(c.color)).join(", ")}${edgeNotes(edges)}`,
			pixels: other.flatMap((c) => pixelsOf(image, c.color)).slice(0, MAX_PIXELS),
			nearEdges: edges,
		});
	}
	return problems;
}
