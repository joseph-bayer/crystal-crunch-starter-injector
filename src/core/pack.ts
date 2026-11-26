// The pack: everything a person enters for one injection, as one .zip.
//
//   pack.json                    the manifest: kind, starter, rival, credits
//   species/<id>.json            one per custom species
//   art/<id>/front.png           front pic, animation frames stacked below the first (40, 48 or 56 wide)
//   art/<id>/back.png            back pic, 48x48
//   art/<id>/icon.png            party icon, two 16x16 frames stacked (also the overworld sprite)
//   art/<id>/footprint.png       16x16, black and white
//   anim/<id>/anim.asm           optional front animation; none (the still pic) if absent
//   anim/<id>/anim_idle.asm      optional idle animation; none if absent
//   cries/<id>.asm               optional custom cry, in the game's cry note format
//
// Species ids are lowercase (ralts, mamoswine); the game's own species are named by their
// constants (PILOSWINE). Every other game value is named by its constant too (PSYCHIC_TYPE,
// GENDER_F50, MOON_STONE).

import { unzipSync, zipSync } from "fflate";

export const PACK_FORMAT = 1;

export type PackKind = "existing" | "new-line" | "extension";
// What an extension adds to its line: new evolutions after a species, or a new first stage before it.
export type ExtensionAdds = "evolutions" | "first-stage";
export const EXTENSION_ADDS: ExtensionAdds[] = ["evolutions", "first-stage"];
export type Shine = "normal" | "shiny" | "alt-shiny";
export type Gender = "male" | "female";

export interface Stats {
	hp: number;
	attack: number;
	defense: number;
	speed: number;
	sp_attack: number;
	sp_defense: number;
}

export interface Dvs {
	attack: number;
	defense: number;
	speed: number;
	special: number;
}

export interface Starter {
	species: string;
	form?: string;
	shine?: Shine;
	nickname?: string;
	gender?: Gender;
	dvs?: Dvs;
	item?: string;
	moves?: string[];
	ball?: string; // the ball it was caught in, which only changes how it looks in the game; POKE_BALL if left out
}

// One way a species evolves. Which fields it takes depends on the method.
export interface Evolution {
	method: string;
	into: string;
	level?: number; // EVOLVE_LEVEL, EVOLVE_STAT
	item?: string; // EVOLVE_ITEM, EVOLVE_ITEM_GENDER; EVOLVE_TRADE's held item, if any
	time?: string; // EVOLVE_HAPPINESS: TR_ANYTIME, TR_MORNDAY or TR_EVENITE
	stat?: string; // EVOLVE_STAT: ATK_GT_DEF, ATK_LT_DEF or ATK_EQ_DEF
	gender?: Gender; // EVOLVE_ITEM_GENDER
}

export interface Manifest {
	format: number;
	kind: PackKind;
	name: string;
	author?: string;
	credits?: { what: string; who: string }[];
	// An extension: the existing species it adds to, which way, and (adding evolutions) that
	// species' new evolutions.
	extends?: { species: string; adds: ExtensionAdds; evolutions?: Evolution[] };
	species?: string[];
	starter: Starter;
	rival: string;
}

// A custom cry is the file cries/<id>.asm.
// A silent one plays nothing.
export type Cry = { base: string; pitch: number; length: number } | { custom: true } | { silent: true };

export interface Species {
	name: string;
	base: Stats;
	types: string[];
	gender: string;
	hatch_cycles: number;
	growth: string;
	egg_groups: string[];
	tmhm: string[];
	learnset: [number, string][];
	egg_moves: string[];
	evolutions: Evolution[];
	dex: {
		category: string;
		height: { feet: number; inches: number };
		weight: number; // pounds, to a tenth
		text: string[][]; // two pages of up to three lines
	};
	cry: Cry;
	icon_palette_order: string[];
	shiny: [number, number, number][]; // light then dark, each channel 0-31
	// The original values, where the game needed something else (Fairy, Erratic, Moonblast).
	source?: Record<string, unknown>;
}

// A pack as files: path -> bytes. Paths use forward slashes, relative to the pack's root.
export type PackFiles = Map<string, Uint8Array>;

export function readZip(bytes: Uint8Array): PackFiles {
	const files: PackFiles = new Map();
	const entries = unzipSync(bytes);
	// A zip made by zipping a folder puts everything under that folder's name; look through it.
	const names = Object.keys(entries).filter((n) => !n.endsWith("/"));
	const root = names.includes("pack.json") ? "" : commonFolder(names);
	for (const name of names) files.set(name.slice(root.length), entries[name]!);
	return files;
}

function commonFolder(names: string[]): string {
	const first = names.find((n) => n.endsWith("/pack.json"));
	return first ? first.slice(0, -"pack.json".length) : "";
}

export function writeZip(files: PackFiles): Uint8Array {
	const entries: Record<string, Uint8Array> = {};
	for (const [name, bytes] of [...files].sort(([a], [b]) => a.localeCompare(b))) entries[name] = bytes;
	return zipSync(entries, { level: 9, mtime: new Date(1980, 0, 1) });
}

export const paths = {
	manifest: "pack.json",
	species: (id: string) => `species/${id}.json`,
	front: (id: string) => `art/${id}/front.png`,
	back: (id: string) => `art/${id}/back.png`,
	icon: (id: string) => `art/${id}/icon.png`,
	footprint: (id: string) => `art/${id}/footprint.png`,
	anim: (id: string) => `anim/${id}/anim.asm`,
	animIdle: (id: string) => `anim/${id}/anim_idle.asm`,
	cry: (id: string) => `cries/${id}.asm`,
};

export function text(bytes: Uint8Array): string {
	return new TextDecoder("utf-8", { fatal: false }).decode(bytes).replace(/^﻿/, "");
}
