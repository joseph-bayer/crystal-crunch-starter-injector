// Pictures for the page: PNGs read from their bytes (never back out of a canvas, which some
// browsers add noise to), recolored for shiny and alternate shiny, and icons painted the way the game
// paints them.

import type { Rgb } from "../../src/core/art.ts";
import type { ColorPair, Game, GameSpecies } from "../../src/core/game.ts";
import type { Shine, Species } from "../../src/core/pack.ts";
import { decodePng, type Image } from "../../src/core/png.ts";
import { crop, iconPalette, paintIcon, picColors, recolor } from "../../src/core/preview.ts";

export const to888 = (c: number[]): Rgb => [0, 1, 2].map((i) => (c[i]! << 3) | (c[i]! >> 2)) as Rgb;
const key = (c: Rgb) => `${c[0] >> 3},${c[1] >> 3},${c[2] >> 3}`;

const cache = new Map<string, Promise<Image | undefined>>();

export function loadPng(url: string): Promise<Image | undefined> {
	let p = cache.get(url);
	if (!p) {
		p = fetch(url).then(async (r) => (r.ok ? decodePng(new Uint8Array(await r.arrayBuffer())) : undefined)).catch(() => undefined);
		cache.set(url, p);
	}
	return p;
}

// A default picture's bytes, as a pack file holds them (the footprint a new species starts with).
const defaults = new Map<string, Promise<Uint8Array | undefined>>();
export function defaultArt(game: Game, release: string, which: keyof Game["data"]["defaultArt"]): Promise<Uint8Array | undefined> {
	const url = `data/${release}/${game.data.defaultArt[which]}`;
	let p = defaults.get(url);
	if (!p) {
		p = fetch(url).then(async (r) => (r.ok ? new Uint8Array(await r.arrayBuffer()) : undefined)).catch(() => undefined);
		defaults.set(url, p);
	}
	return p;
}

export function firstFrame(image: Image): Image {
	return image.height > image.width ? crop(image, 0, image.width) : image;
}

// The pic with its two colors (light, dark) made these two.
export function withColors(image: Image, from: Rgb[], to: Rgb[]): Image {
	const map = new Map(from.map((c, i) => [key(c), to[i] ?? to[0]!]));
	return recolor(image, (c) => map.get(key(c)) ?? c);
}

export interface Look {
	front?: Image;
	back?: Image;
	// The overworld sprite: the icon's two frames, painted
	icon?: [Image, Image];
	colors: Rgb[];
}

function paintedIcon(icon: Image | undefined, colors: Rgb[], order: string[], shiny: boolean): [Image, Image] | undefined {
	if (!icon) return undefined;
	const painted = paintIcon(icon, iconPalette(colors, order, shiny));
	return [crop(painted, 0, 16), crop(painted, 16, 16)];
}

function shineColors(pair: ColorPair | null | undefined): Rgb[] | undefined {
	return pair?.length ? pair.map(to888) : undefined;
}

// One of the game's species, in a form and a shine.
export async function gameLook(release: string, s: GameSpecies, form: string | undefined, shine: Shine): Promise<Look> {
	const formArt = form ? s.formArt?.[form] : undefined;
	const url = (folder: string, file: string) => `data/${release}/art/${folder}/${file}`;
	const pick = (file: "front" | "back" | "icon") => {
		const folder = formArt?.[file] ? formArt.folder : s.art[file] ? s.art.folder : undefined;
		// Unown has no art of its own, only its letters'
		const fallback = !folder && s.formArt ? Object.values(s.formArt).find((a) => a[file])?.folder : undefined;
		const f = folder ?? fallback;
		return f ? loadPng(url(f, file + ".png")) : Promise.resolve(undefined);
	};
	const [front, back, icon] = await Promise.all([pick("front"), pick("back"), pick("icon")]);
	const still = front && firstFrame(front);
	const own = picColors(still, back);
	const normal = shineColors(formArt?.normal) ?? own;
	const target = shine === "alt-shiny" ? shineColors(s.art.altShiny) : shine === "shiny" ? shineColors(formArt?.shiny) ?? shineColors(s.art.shiny) : normal;
	const colors = target ?? normal;
	return {
		front: still && withColors(still, own, colors),
		back: back && withColors(back, own, colors),
		icon: paintedIcon(icon, colors, s.iconPaletteOrder, shine !== "normal"),
		colors,
	};
}

// A custom species from the pack's own pictures.
export function customLook(s: Species, images: { front?: Image; back?: Image; icon?: Image }, shiny: boolean): Look {
	const still = images.front && firstFrame(images.front);
	const own = picColors(still, images.back);
	const colors = shiny && s.shiny?.length === 2 ? s.shiny.map(to888) : own;
	return {
		front: still && withColors(still, own, colors),
		back: images.back && withColors(images.back, own, colors),
		icon: paintedIcon(images.icon, colors, s.icon_palette_order ?? [], shiny),
		colors,
	};
}

export function tryDecode(bytes: Uint8Array | undefined): Image | undefined {
	if (!bytes) return undefined;
	try {
		return decodePng(bytes);
	} catch {
		return undefined;
	}
}
