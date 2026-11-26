// The pack as the page edits it: the manifest's fields, each custom species' data, and the files that
// stay files (art, animations, a custom cry). It becomes pack files for the validator, the injector
// and export; a pack's files (an imported .zip) become it again. It's kept in the browser, so a
// refresh loses nothing.

import { PACK_FORMAT, paths, text, type Evolution, type ExtensionAdds, type Manifest, type PackFiles, type PackKind, type Species, type Starter } from "../../src/core/pack.ts";

export interface PackState {
	kind: PackKind;
	name: string;
	author: string;
	// Who made what: { what, who }; an image's artist has the image's path in the pack as `what`
	credits: { what: string; who: string }[];
	extendsSpecies: string;
	// After the species (new evolutions) or before it (a new first stage); "" until picked
	extendsAdds: ExtensionAdds | "";
	extendsEvolutions: Evolution[];
	species: { id: string; data: Species }[];
	// Art and other files, by their path in the pack, as base64
	files: Record<string, string>;
	starter: Starter;
	rival: string;
}

export const RIVAL_LINES = ["CHIKORITA", "CYNDAQUIL", "TOTODILE"];
const STORAGE_KEY = "crystal-crunch-starter-injector:pack";

export function initialState(): PackState {
	return {
		kind: "existing",
		name: "My starter",
		author: "",
		credits: [],
		extendsSpecies: "",
		extendsAdds: "",
		extendsEvolutions: [],
		species: [],
		files: {},
		starter: { species: "BULBASAUR", shine: "normal" },
		rival: "CHIKORITA",
	};
}

// A new custom species to start from: plain numbers the person changes. tmhm: the TMs it starts
// knowing how to learn, the ones nearly every species learns
export function blankSpecies(name: string, tmhm: string[] = []): Species {
	return {
		name,
		base: { hp: 50, attack: 50, defense: 50, speed: 50, sp_attack: 50, sp_defense: 50 },
		types: ["NORMAL"],
		gender: "GENDER_F50",
		hatch_cycles: 20,
		growth: "GROWTH_MEDIUM_FAST",
		egg_groups: ["EGG_GROUND", "EGG_GROUND"],
		tmhm: [...tmhm],
		learnset: [[1, "TACKLE"]],
		egg_moves: [],
		evolutions: [],
		dex: { category: "NEW", height: { feet: 1, inches: 0 }, weight: 10, text: [["A #MON of its", "own kind."], ["Little is known", "about it."]] },
		cry: { silent: true },
		icon_palette_order: [],
		shiny: [[31, 31, 16], [16, 16, 8]],
	};
}

export function newSpeciesId(state: PackState): string {
	for (let n = 1; ; n++) if (!state.species.some((s) => s.id === `mon${n}`)) return `mon${n}`;
}

const encoder = new TextEncoder();
const json = (v: unknown) => encoder.encode(JSON.stringify(v, null, "\t") + "\n");

export function toBase64(bytes: Uint8Array): string {
	let s = "";
	for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return btoa(s);
}

export function fromBase64(b64: string): Uint8Array {
	const s = atob(b64);
	const out = new Uint8Array(s.length);
	for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
	return out;
}

export function manifestOf(state: PackState): Manifest {
	const m: Manifest = { format: PACK_FORMAT, kind: state.kind, name: state.name, starter: cleanStarter(state.starter), rival: state.rival };
	if (state.author.trim()) m.author = state.author;
	// Credits for art of a species no longer in the pack go, as its files do
	const ids = new Set(state.species.map((s) => s.id));
	const credits = state.credits.filter((c) => c.who.trim() && (!c.what.startsWith("art/") || ids.has(c.what.split("/")[1]!)));
	if (credits.length) m.credits = credits;
	if (state.kind !== "existing") m.species = state.species.map((s) => s.id);
	if (state.kind === "extension") {
		m.extends = { species: state.extendsSpecies, adds: state.extendsAdds as ExtensionAdds };
		if (state.extendsEvolutions.length) m.extends.evolutions = state.extendsEvolutions;
	}
	return m;
}

// The starter without the fields left empty.
function cleanStarter(st: Starter): Starter {
	const out: Starter = { species: st.species };
	if (st.form) out.form = st.form;
	if (st.shine && st.shine !== "normal") out.shine = st.shine;
	if (st.nickname) out.nickname = st.nickname;
	if (st.gender) out.gender = st.gender;
	if (st.dvs) out.dvs = st.dvs;
	if (st.item) out.item = st.item;
	if (st.moves?.length) out.moves = st.moves;
	return out;
}

export function toFiles(state: PackState): PackFiles {
	const files: PackFiles = new Map();
	files.set(paths.manifest, json(manifestOf(state)));
	if (state.kind === "existing") return files;
	const ids = new Set(state.species.map((s) => s.id));
	for (const s of state.species) files.set(paths.species(s.id), json(s.data));
	for (const [path, b64] of Object.entries(state.files)) {
		// Only the files of species still in the pack: art/<id>/..., anim/<id>/..., cries/<id>.asm
		const id = path.split("/")[1]!.replace(/\.asm$/, "");
		if (ids.has(id)) files.set(path, fromBase64(b64));
	}
	return files;
}

export function fromFiles(files: PackFiles): PackState {
	const read = (path: string) => {
		const bytes = files.get(path);
		if (!bytes) throw new Error(`the pack has no ${path}`);
		return JSON.parse(text(bytes));
	};
	const m = read(paths.manifest) as Manifest;
	const state = initialState();
	state.kind = m.kind;
	state.name = m.name ?? "";
	state.author = m.author ?? "";
	state.credits = m.credits ?? [];
	state.starter = m.starter;
	state.rival = m.rival;
	state.extendsSpecies = m.extends?.species ?? "";
	state.extendsAdds = m.extends?.adds ?? "";
	state.extendsEvolutions = m.extends?.evolutions ?? [];
	state.species = (m.species ?? []).map((id) => ({ id, data: withoutRetired(read(paths.species(id)) as Species) }));
	for (const [path, bytes] of files) {
		if (path.startsWith("art/") || path.startsWith("anim/") || path.startsWith("cries/")) state.files[path] = toBase64(bytes);
	}
	return state;
}

export function saveState(state: PackState) {
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
	} catch {
		// Storage full or off: the pack can still be exported
	}
}

// Work from before a field was retired is loaded without it rather than reported: menu_icon_pals (the
// game colors icons from the mon's own colors), and the EV yield, catch rate, base experience and
// wild held items (the injector sets them)
const RETIRED = ["menu_icon_pals", "evs", "catch_rate", "base_exp", "items"];
function withoutRetired(data: Species): Species {
	return Object.fromEntries(Object.entries(data).filter(([k]) => !RETIRED.includes(k))) as unknown as Species;
}

export function loadState(): PackState | undefined {
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		// Fields added since the work was kept start as a new pack's
		if (!raw) return undefined;
		const state = { ...initialState(), ...(JSON.parse(raw) as Partial<PackState>) };
		state.species = state.species.map((s) => ({ ...s, data: withoutRetired(s.data) }));
		return state;
	} catch {
		return undefined;
	}
}
