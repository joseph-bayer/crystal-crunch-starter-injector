// The pack validator: everything that has to be true of a pack before it may go into a ROM. The
// web page, the command line and the tests all use this one check.
//
// Every problem names its file, and the field, line or pixels it's about, in plain words.

import { checkAnim } from "./anim.ts";
import {
	checkFootprint,
	clearToWhite,
	checkIcon,
	checkPicColors,
	checkSharedColors,
	checkSize,
	type ArtProblem,
	type Pixel,
	type Rgb,
} from "./art.ts";
import { checkCry } from "./cry.ts";
import { animScript } from "./encode.ts";
import type { Game, GameSpecies } from "./game.ts";
import { EXTENSION_ADDS, PACK_FORMAT, paths, text, type Evolution, type Manifest, type PackFiles, type Species } from "./pack.ts";
import { decodePng, PngError, type Image } from "./png.ts";

export interface Problem {
	file: string;
	field?: string;
	line?: number;
	message: string;
	pixels?: Pixel[];
	nearDuplicates?: [Rgb, Rgb][];
	nearEdges?: [Rgb, Rgb][]; // an almost-black or almost-white color, and the black or white it means
	toGrays?: [Rgb, Rgb][]; // a colored icon's recolorings into its grays, made together
}

export interface Checked {
	problems: Problem[];
	manifest?: Manifest;
	species: Map<string, Species>;
	images: Map<string, Image>;
}

const KINDS = ["existing", "new-line", "extension"];
const SHINES = ["normal", "shiny", "alt-shiny"];
const GENDERS = ["male", "female"];
const RIVAL_LINES = ["CHIKORITA", "CYNDAQUIL", "TOTODILE"];
const STAT_KEYS = ["hp", "attack", "defense", "speed", "sp_attack", "sp_defense"] as const;
const DV_KEYS = ["attack", "defense", "speed", "special"] as const;
const ID = /^[a-z][a-z0-9_]*$/;
const MAX_MOVES = 4;
const MAX_LEVEL = 100;
// The game's longest Pokédex category and text line, measured from its own entries.
const DEX_CATEGORY_LENGTH = 11;
const DEX_LINE_LENGTH = 18;
const DEX_LINES_PER_PAGE = 3;
const DEX_PAGES = 2;
// A front pic is 5, 6 or 7 tiles square.
const FRONT_WIDTHS = [40, 48, 56];
const BACK_SIZE = 48;
const ICON = { width: 16, height: 32 };
const FOOTPRINT = 16;

const SPECIES_FIELDS = [
	"name", "base", "types", "gender", "hatch_cycles", "growth",
	"egg_groups", "tmhm", "learnset", "egg_moves", "evolutions", "dex", "cry", "icon_palette_order",
	"shiny", "source",
];
const MANIFEST_FIELDS = ["format", "kind", "name", "author", "credits", "extends", "species", "starter", "rival"];
const STARTER_FIELDS = ["species", "form", "shine", "nickname", "gender", "dvs", "item", "moves", "ball"];
const EVOLUTION_FIELDS: Record<string, string[]> = {
	EVOLVE_LEVEL: ["level"],
	EVOLVE_ITEM: ["item"],
	EVOLVE_TRADE: [],
	EVOLVE_HAPPINESS: ["time"],
	EVOLVE_STAT: ["level", "stat"],
	EVOLVE_ITEM_GENDER: ["item", "gender"],
};
const OPTIONAL_EVOLUTION_FIELDS: Record<string, string[]> = { EVOLVE_TRADE: ["item"] };

type Json = unknown;
const isObject = (v: Json): v is Record<string, Json> => typeof v === "object" && v !== null && !Array.isArray(v);
const isInt = (v: Json): v is number => typeof v === "number" && Number.isInteger(v);
const list = (words: Iterable<string>) => [...words].join(", ");

class Checker {
	readonly problems: Problem[] = [];
	readonly game: Game;
	// An evolution into nothing: the line can't be traced, so it isn't, rather than piling on.
	lineBroken = false;
	constructor(game: Game) {
		this.game = game;
	}

	say(file: string, field: string | undefined, message: string, extra: Partial<Problem> = {}) {
		this.problems.push({ file, ...(field ? { field } : {}), message, ...extra });
	}

	fields(file: string, field: string, value: Record<string, Json>, allowed: string[]) {
		for (const k of Object.keys(value)) {
			if (!allowed.includes(k)) this.say(file, field ? `${field}.${k}` : k, `there's no field called ${k} (did you mean one of ${list(allowed)}?)`);
		}
	}

	int(file: string, field: string, v: Json, lo: number, hi: number, what = "a whole number"): v is number {
		if (!isInt(v) || v < lo || v > hi) {
			this.say(file, field, `${JSON.stringify(v) ?? "nothing"}: it must be ${what} from ${lo} to ${hi}`);
			return false;
		}
		return true;
	}

	oneOf(file: string, field: string, v: Json, allowed: Set<string> | string[], what: string): v is string {
		const set = allowed instanceof Set ? allowed : new Set(allowed);
		if (typeof v !== "string" || !set.has(v)) {
			const shown = set.size <= 12 ? ` (${list(set)})` : "";
			this.say(file, field, `${JSON.stringify(v) ?? "nothing"} isn't ${what}${shown}`);
			return false;
		}
		return true;
	}

	text(file: string, field: string, v: Json, max: number, chars: Set<string>, what: string, allowEmpty = false): v is string {
		if (typeof v !== "string" || (!allowEmpty && !v.length)) {
			this.say(file, field, `${what} is missing`);
			return false;
		}
		const length = [...v].length;
		if (length > max) {
			this.say(file, field, `"${v}" is ${length} characters; ${what} has room for ${max}`);
			return false;
		}
		const bad = [...new Set([...v].filter((c) => !chars.has(c)))];
		if (bad.length) {
			this.say(file, field, `"${v}" uses ${bad.map((c) => `"${c}"`).join(", ")}, which the game can't show in ${what}`);
			return false;
		}
		return true;
	}

	move(file: string, field: string, v: Json): v is string {
		if (typeof v === "string" && this.game.moves.has(v)) return true;
		this.say(file, field, `${JSON.stringify(v) ?? "nothing"} isn't one of the game's moves (its 251 Gen 2 moves, by constant: TACKLE, PSYCHIC_M, ...)`);
		return false;
	}

	moves(file: string, field: string, v: Json, check?: (move: string, field: string) => void) {
		if (!Array.isArray(v)) {
			this.say(file, field, "must be a list of moves");
			return;
		}
		const seen = new Set<string>();
		v.forEach((m, i) => {
			if (!this.move(file, `${field}[${i}]`, m)) return;
			if (seen.has(m)) this.say(file, `${field}[${i}]`, `${m} is listed twice`);
			seen.add(m);
			check?.(m, `${field}[${i}]`);
		});
	}
}

export function validatePack(files: PackFiles, game: Game): Checked {
	const c = new Checker(game);
	const checked: Checked = { problems: c.problems, species: new Map(), images: new Map() };

	const json = (file: string): Json | undefined => {
		const bytes = files.get(file);
		if (!bytes) {
			c.say(file, undefined, "the file is missing");
			return undefined;
		}
		try {
			return JSON.parse(text(bytes));
		} catch (e) {
			c.say(file, undefined, `it isn't valid JSON: ${(e as Error).message}`);
			return undefined;
		}
	};

	const manifest = json(paths.manifest);
	if (manifest === undefined) return checked;
	if (!isObject(manifest)) {
		c.say(paths.manifest, undefined, "it must hold one JSON object");
		return checked;
	}
	const m = manifest as Partial<Manifest> & Record<string, Json>;
	const mf = paths.manifest;
	c.fields(mf, "", m, MANIFEST_FIELDS);
	if (m.format !== PACK_FORMAT) {
		c.say(mf, "format", `format ${JSON.stringify(m.format)}: this injector reads packs of format ${PACK_FORMAT}`);
		return checked;
	}
	checked.manifest = m as Manifest;
	if (!c.oneOf(mf, "kind", m.kind, KINDS, "a kind of pack")) return checked;
	if (typeof m.name !== "string" || !m.name.trim()) c.say(mf, "name", "the pack needs a name");
	if (m.author !== undefined && typeof m.author !== "string") c.say(mf, "author", "must be text");
	if (m.credits !== undefined) {
		if (!Array.isArray(m.credits)) c.say(mf, "credits", "must be a list of { what, who }");
		else {
			m.credits.forEach((cr, i) => {
				if (!isObject(cr) || typeof cr.what !== "string" || typeof cr.who !== "string") {
					c.say(mf, `credits[${i}]`, "each credit is { \"what\": ..., \"who\": ... }");
				}
			});
		}
	}
	c.oneOf(mf, "rival", m.rival, RIVAL_LINES, "a line the rival can take");

	// The species the pack adds.
	const ids: string[] = [];
	if (m.kind === "existing") {
		if (m.species !== undefined && (!Array.isArray(m.species) || m.species.length)) {
			c.say(mf, "species", "an existing-Pokémon pack adds no species; leave species out");
		}
		if (m.extends !== undefined) c.say(mf, "extends", "only an extension pack extends a line");
	} else {
		const slots = game.data.limits.newSpeciesSlots;
		if (m.species === undefined || (Array.isArray(m.species) && !m.species.length)) {
			c.say(mf, "species", "the pack has no Pokémon yet: add one");
		} else if (!Array.isArray(m.species)) {
			c.say(mf, "species", "list the pack's species, by their ids (the names of their files in species/)");
		} else {
			if (m.species.length > slots) c.say(mf, "species", `${m.species.length} species; the game has room for ${slots}`);
			m.species.forEach((id, i) => {
				if (typeof id !== "string" || !ID.test(id)) {
					c.say(mf, `species[${i}]`, `${JSON.stringify(id)}: a species id is lowercase letters, digits and _, starting with a letter`);
				} else if (ids.includes(id)) c.say(mf, `species[${i}]`, `${id} is listed twice`);
				else ids.push(id);
			});
		}
	}

	// What an extension extends, and which way: new evolutions after any of the game's species, or a
	// new first stage before a line's first.
	let extended: GameSpecies | undefined;
	let before: GameSpecies | undefined;
	if (m.kind === "extension") {
		const ext = m.extends;
		if (!isObject(ext)) {
			c.say(mf, "extends", "an extension names the species it extends and which way: { \"species\": \"PILOSWINE\", \"adds\": \"evolutions\", \"evolutions\": [...] }");
		} else {
			c.fields(mf, "extends", ext, ["species", "adds", "evolutions"]);
			if (ext.species === undefined || ext.species === "") {
				c.say(mf, "extends.species", "pick the line it extends");
			} else if (typeof ext.species !== "string" || !game.species.has(ext.species)) {
				c.say(mf, "extends.species", `${JSON.stringify(ext.species)} isn't one of the game's Pokémon`);
			} else if (ext.adds === undefined || (ext.adds as Json) === "") {
				c.say(mf, "extends.adds", `pick whether your Pokémon come after ${ext.species} or before it`);
			} else if (c.oneOf(mf, "extends.adds", ext.adds, EXTENSION_ADDS, "a way to extend a line")) {
				const species = ext.species;
				if (ext.adds === "evolutions") {
					extended = game.species.get(species);
					if (!Array.isArray(ext.evolutions) || !ext.evolutions.length) {
						c.say(mf, "extends.evolutions", `how ${species} evolves into the pack's species is missing`);
					} else {
						ext.evolutions.forEach((e, i) => checkEvolution(c, mf, `extends.evolutions[${i}]`, e, species, ids, undefined));
					}
				} else {
					const first = game.firstStageOf(species);
					if (first !== species) {
						c.say(mf, "extends.species", `${species} isn't its line's first stage, so nothing can come before it; ${first} is`);
					} else {
						extended = before = game.species.get(species);
						if (ext.evolutions !== undefined) {
							c.say(mf, "extends.evolutions", `${species} gains a new first stage, so the pack's species evolve into it; give the evolutions in their species files`);
						}
					}
				}
			}
		}
	}

	// Each species.
	for (const id of ids) {
		const file = paths.species(id);
		const s = json(file);
		if (s === undefined) continue;
		if (!isObject(s)) {
			c.say(file, undefined, "it must hold one JSON object");
			continue;
		}
		checked.species.set(id, s as unknown as Species);
		checkSpecies(c, file, id, s, ids, before);
		checkArt(c, files, id, checked);
		const cry = s.cry;
		if (isObject(cry) && cry.custom === true) {
			const cf = paths.cry(id);
			const bytes = files.get(cf);
			if (!bytes) c.say(cf, undefined, "the custom cry is missing (or give the species a base cry, pitch and length)");
			else {
				const cry = checkCry(text(bytes));
				for (const p of cry.problems) c.say(cf, undefined, p.message, { line: p.line });
				const room = game.data.limits.room.cryRoom;
				if (!cry.problems.length && cry.bytes > room) c.say(cf, undefined, `the cry takes ${cry.bytes} bytes; the game has room for ${room}`);
			}
		}
	}

	// The species' places in their line.
	if ((m.kind === "new-line" || (m.kind === "extension" && extended)) && !c.lineBroken) checkLine(c, checked, ids, extended);

	// Files nothing uses.
	const used = new Set([paths.manifest, ...ids.flatMap((id) => [paths.species(id), paths.front(id), paths.back(id), paths.icon(id), paths.footprint(id), paths.anim(id), paths.animIdle(id), paths.cry(id)])]);
	for (const f of files.keys()) {
		if (!used.has(f)) c.say(f, undefined, "nothing in the pack uses this file; is it for a species pack.json doesn't list, or misnamed?");
	}

	checkStarter(c, mf, m, ids, checked, extended);
	return checked;
}

function checkEvolution(c: Checker, file: string, field: string, e: Json, from: string, ids: string[], extended: GameSpecies | undefined) {
	if (!isObject(e)) {
		c.say(file, field, "an evolution is { \"method\": ..., \"into\": ..., and the method's own fields }");
		return;
	}
	const known = Object.keys(EVOLUTION_FIELDS);
	if (typeof e.method !== "string" || !known.includes(e.method)) {
		c.say(file, `${field}.method`, `${JSON.stringify(e.method) ?? "nothing"} isn't a way to evolve (${list(known)})`);
		return;
	}
	const method = e.method;
	if (!c.game.hasEvolutionMethod(method)) c.say(file, `${field}.method`, `${method} isn't in this release of the game yet`);
	const needs = EVOLUTION_FIELDS[method]!;
	c.fields(file, field, e, ["method", "into", ...needs, ...(OPTIONAL_EVOLUTION_FIELDS[method] ?? [])]);
	for (const k of needs) if (e[k] === undefined) c.say(file, `${field}.${k}`, `${method} needs ${k}`);
	if (e.level !== undefined) c.int(file, `${field}.level`, e.level, 1, MAX_LEVEL, "a level");
	if (e.item !== undefined && c.oneOf(file, `${field}.item`, e.item, new Set(c.game.items.keys()), "one of the game's items")) {
		if (!c.game.items.get(e.item)!.holdable && method === "EVOLVE_TRADE") c.say(file, `${field}.item`, `${e.item} can't be held`);
	}
	if (e.time !== undefined) c.oneOf(file, `${field}.time`, e.time, c.game.happinessTriggers, "a time of day");
	if (e.stat !== undefined) c.oneOf(file, `${field}.stat`, e.stat, c.game.statTriggers, "an Attack/Defense comparison");
	if (e.gender !== undefined) c.oneOf(file, `${field}.gender`, e.gender, GENDERS, "a gender");
	const into = e.into;
	const targets = new Set([...ids, ...(extended ? [extended.id] : [])]);
	if (into === undefined || into === "") {
		c.say(file, `${field}.into`, "pick what it evolves into");
		c.lineBroken = true;
	} else if (typeof into !== "string" || !targets.has(into)) {
		c.say(file, `${field}.into`, `${JSON.stringify(into)}: a species evolves into one of the pack's species (${list(targets)})`);
		c.lineBroken = true;
	} else if (into === from) {
		c.say(file, `${field}.into`, "a species can't evolve into itself");
		c.lineBroken = true;
	}
}

// before: the existing first stage the pack's species come before, if they do
function checkSpecies(c: Checker, file: string, id: string, s: Record<string, Json>, ids: string[], before: GameSpecies | undefined) {
	const g = c.game;
	c.fields(file, "", s, SPECIES_FIELDS);
	for (const k of SPECIES_FIELDS) if (k !== "source" && s[k] === undefined) c.say(file, k, `${k} is missing`);
	const nameChars = new Set(Object.keys(g.data.nameChars));
	if (c.text(file, "name", s.name, g.data.limits.speciesNameLength, nameChars, "a species name")) {
		const clash = g.data.species.find((x) => x.name === (s.name as string).toUpperCase());
		if (clash) c.say(file, "name", `${clash.name} is already one of the game's species`);
	}
	const stats = (field: string, lo: number, hi: number) => {
		const v = s[field];
		if (!isObject(v)) {
			if (v !== undefined) c.say(file, field, `six numbers: ${list(STAT_KEYS)}`);
			return undefined;
		}
		c.fields(file, field, v, [...STAT_KEYS]);
		let total = 0;
		let ok = true;
		for (const k of STAT_KEYS) {
			if (c.int(file, `${field}.${k}`, v[k], lo, hi)) total += v[k] as number;
			else ok = false;
		}
		return ok ? total : undefined;
	};
	stats("base", 1, 255);

	if (Array.isArray(s.types) && s.types.length >= 1 && s.types.length <= 2) {
		s.types.forEach((t, i) => {
			if (t === "FAIRY" || t === "FAIRY_TYPE") {
				c.say(file, `types[${i}]`, "Gen 2 has no Fairy type: drop it from a dual type, or use NORMAL for a pure Fairy, as Gen 2 did for Clefairy, Snubbull and Togepi");
			} else c.oneOf(file, `types[${i}]`, t, g.types, "a Gen 2 type");
		});
		if (s.types.length === 2 && s.types[0] === s.types[1]) c.say(file, "types", "a single type is listed once");
	} else if (s.types !== undefined) c.say(file, "types", "one or two types");

	if (s.hatch_cycles !== undefined) {
		const { min, max } = g.hatchCycles;
		c.int(file, "hatch_cycles", s.hatch_cycles, min, max, "a number of egg cycles the game's species use");
	}
	if (s.gender !== undefined) c.oneOf(file, "gender", s.gender, g.genderRatios, "a gender ratio");
	if (s.growth !== undefined) c.oneOf(file, "growth", s.growth, g.growthRates, "a Gen 2 growth rate (Erratic and Fluctuating need mapping)");
	if (Array.isArray(s.egg_groups) && s.egg_groups.length === 2) {
		s.egg_groups.forEach((e, i) => c.oneOf(file, `egg_groups[${i}]`, e, g.eggGroups, "an egg group"));
	} else if (s.egg_groups !== undefined) c.say(file, "egg_groups", "two egg groups (the same one twice for one)");

	if (s.tmhm !== undefined) {
		c.moves(file, "tmhm", s.tmhm, (move, field) => {
			if (!g.teachable.has(move)) c.say(file, field, `${move} isn't a TM, HM or tutor move`);
		});
	}
	if (s.egg_moves !== undefined) c.moves(file, "egg_moves", s.egg_moves);
	if (Array.isArray(s.egg_moves) && s.egg_moves.length > g.data.limits.room.eggMoves) {
		c.say(file, "egg_moves", `${s.egg_moves.length} egg moves; the game has room for ${g.data.limits.room.eggMoves}`);
	}
	if (Array.isArray(s.learnset)) {
		if (!s.learnset.length) c.say(file, "learnset", "a species learns at least one move");
		const most = g.data.limits.room.levelUpMoves;
		if (s.learnset.length > most) c.say(file, "learnset", `${s.learnset.length} level-up moves; the game has room for ${most}`);
		let last = 0;
		s.learnset.forEach((row, i) => {
			if (!Array.isArray(row) || row.length !== 2) {
				c.say(file, `learnset[${i}]`, "each move is [level, MOVE]");
				return;
			}
			if (c.int(file, `learnset[${i}][0]`, row[0], 1, MAX_LEVEL, "a level")) {
				if ((row[0] as number) < last) c.say(file, `learnset[${i}][0]`, `level ${row[0]} comes after level ${last}; list the moves in level order`);
				last = Math.max(last, row[0] as number);
			}
			c.move(file, `learnset[${i}][1]`, row[1]);
		});
	} else if (s.learnset !== undefined) c.say(file, "learnset", "a list of [level, MOVE]");

	if (Array.isArray(s.evolutions)) {
		const most = g.data.limits.room.evolutions;
		if (s.evolutions.length > most) c.say(file, "evolutions", `${s.evolutions.length} evolutions; the game has room for ${most}`);
		s.evolutions.forEach((e, i) => checkEvolution(c, file, `evolutions[${i}]`, e, id, ids, before));
	} else if (s.evolutions !== undefined) c.say(file, "evolutions", "a list of evolutions ([] for none)");

	const dex = s.dex;
	if (isObject(dex)) {
		c.fields(file, "dex", dex, ["category", "height", "weight", "text"]);
		c.text(file, "dex.category", dex.category, DEX_CATEGORY_LENGTH, nameChars, "a Pokédex category");
		const h = dex.height;
		if (isObject(h)) {
			c.int(file, "dex.height.feet", h.feet, 0, 655, "feet");
			c.int(file, "dex.height.inches", h.inches, 0, 11, "inches");
		} else c.say(file, "dex.height", "{ \"feet\": ..., \"inches\": ... }");
		const w = dex.weight;
		if (typeof w !== "number" || w < 0 || w > 6553.5 || Math.abs(w * 10 - Math.round(w * 10)) > 1e-9) {
			c.say(file, "dex.weight", `${JSON.stringify(w)}: the weight in pounds, to a tenth, 0 to 6553.5`);
		}
		const pages = dex.text;
		const dexChars = new Set([...nameChars, "#"]);
		if (!Array.isArray(pages) || !pages.length || pages.length > DEX_PAGES) {
			c.say(file, "dex.text", `one or two pages, each a list of up to ${DEX_LINES_PER_PAGE} lines`);
		} else {
			pages.forEach((page, p) => {
				if (!Array.isArray(page) || !page.length || page.length > DEX_LINES_PER_PAGE) {
					c.say(file, `dex.text[${p}]`, `a page is a list of 1 to ${DEX_LINES_PER_PAGE} lines`);
					return;
				}
				page.forEach((line, l) => c.text(file, `dex.text[${p}][${l}]`, line, DEX_LINE_LENGTH, dexChars, "a Pokédex line", true));
			});
		}
	} else if (dex !== undefined) c.say(file, "dex", "{ category, height, weight, text }");

	const cry = s.cry;
	if (isObject(cry)) {
		if (cry.custom === true) c.fields(file, "cry", cry, ["custom"]);
		else if (cry.silent === true) c.fields(file, "cry", cry, ["silent"]);
		else {
			c.fields(file, "cry", cry, ["base", "pitch", "length", "custom"]);
			c.oneOf(file, "cry.base", cry.base, g.cries, "one of the game's cries (CRY_...)");
			c.int(file, "cry.pitch", cry.pitch, -32768, 32767, "a pitch");
			c.int(file, "cry.length", cry.length, 1, 65535, "a length");
		}
	} else if (cry !== undefined) c.say(file, "cry", "{ \"base\": CRY_..., \"pitch\": ..., \"length\": ... }, { \"silent\": true }, or { \"custom\": true } with the notes in " + paths.cry(id));

	if (Array.isArray(s.icon_palette_order)) {
		const seen = new Set<string>();
		s.icon_palette_order.forEach((f, i) => {
			if (c.oneOf(file, `icon_palette_order[${i}]`, f, g.iconPaletteOrderFlags, "an icon palette flag")) {
				if (seen.has(f)) c.say(file, `icon_palette_order[${i}]`, `${f} is listed twice`);
				seen.add(f);
			}
		});
	} else if (s.icon_palette_order !== undefined) c.say(file, "icon_palette_order", "a list of flags ([] for none)");
	if (Array.isArray(s.shiny) && s.shiny.length === 2) {
		s.shiny.forEach((color, i) => {
			if (!Array.isArray(color) || color.length !== 3 || !color.every((v) => isInt(v) && v >= 0 && v <= 31)) {
				c.say(file, `shiny[${i}]`, "a color is [red, green, blue], each 0 to 31");
			}
		});
	} else if (s.shiny !== undefined) c.say(file, "shiny", "two colors, light then dark, each [red, green, blue] from 0 to 31");
	if (s.source !== undefined && !isObject(s.source)) c.say(file, "source", "the original values, as an object");
}

function loadImage(c: Checker, files: PackFiles, file: string, checked: Checked): Image | undefined {
	const bytes = files.get(file);
	if (!bytes) {
		c.say(file, undefined, "the picture is missing");
		return undefined;
	}
	try {
		const image = clearToWhite(decodePng(bytes));
		checked.images.set(file, image);
		return image;
	} catch (e) {
		c.say(file, undefined, e instanceof PngError ? `it can't be read: ${e.message}` : `it can't be read: ${(e as Error).message}`);
		return undefined;
	}
}

function checkArt(c: Checker, files: PackFiles, id: string, checked: Checked) {
	const report = (file: string, problems: ArtProblem[]) => {
		for (const p of problems) {
			c.say(file, undefined, p.message, { ...(p.pixels ? { pixels: p.pixels } : {}), ...(p.nearDuplicates?.length ? { nearDuplicates: p.nearDuplicates } : {}), ...(p.nearEdges?.length ? { nearEdges: p.nearEdges } : {}), ...(p.toGrays?.length ? { toGrays: p.toGrays } : {}) });
		}
	};
	const front = loadImage(c, files, paths.front(id), checked);
	const back = loadImage(c, files, paths.back(id), checked);
	const icon = loadImage(c, files, paths.icon(id), checked);
	const footprint = loadImage(c, files, paths.footprint(id), checked);
	let frames = 0;
	if (front) {
		const size = checkSize(front, FRONT_WIDTHS, (w) => front.height >= w && front.height % w === 0,
			"a front pic is 40, 48 or 56 pixels wide, and as tall as it's wide for each animation frame (the still pic first, then the frames below it)");
		report(paths.front(id), size);
		if (!size.length) frames = front.height / front.width;
		const colors = checkPicColors(front);
		report(paths.front(id), colors);
		const room = c.game.data.limits.room;
		if (frames > room.frontFrames) {
			c.say(paths.front(id), undefined, `${frames} frames (the still pic and ${frames - 1} more); the game has room for ${room.frontFrames}`);
		} else if (frames && !colors.length) {
			// As the game stores it: every tile of the still pic, then each tile a later frame
			// brings that isn't stored yet
			const w = front.width / 8;
			const tileKey = (tx: number, ty: number) => {
				let key = "";
				for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
					const p = ((ty * 8 + y) * front.width + tx * 8 + x) * 4;
					key += `${front.rgba[p]! >> 3},${front.rgba[p + 1]! >> 3},${front.rgba[p + 2]! >> 3};`;
				}
				return key;
			};
			const stored = new Set<string>();
			let count = 0;
			for (let ty = 0; ty < front.height / 8; ty++) {
				for (let tx = 0; tx < w; tx++) {
					const key = tileKey(tx, ty);
					if (ty < w || !stored.has(key)) count++;
					stored.add(key);
				}
			}
			if (count > room.frontTiles) {
				c.say(paths.front(id), undefined, `its frames need ${count} tiles of 8x8; the game has room for ${room.frontTiles} (frames that reuse tiles the pic already has take less)`);
			}
		}
	}
	if (back) {
		report(paths.back(id), checkSize(back, [BACK_SIZE], (w) => back.height === w, "a back pic is 48x48"));
		report(paths.back(id), checkPicColors(back));
	}
	if (front && back) report(paths.back(id), checkSharedColors(front, back));
	if (icon) {
		report(paths.icon(id), checkSize(icon, [ICON.width], () => icon.height === ICON.height, "an icon is 16x32: two 16x16 frames, one above the other"));
		report(paths.icon(id), checkIcon(icon));
	}
	if (footprint) {
		report(paths.footprint(id), checkSize(footprint, [FOOTPRINT], (w) => footprint.height === w, "a footprint is 16x16"));
		report(paths.footprint(id), checkFootprint(footprint));
	}
	for (const file of [paths.anim(id), paths.animIdle(id)]) {
		const bytes = files.get(file);
		if (!bytes) continue;
		if (!frames) {
			c.say(file, undefined, "the animation can't be checked until the front pic's size is right");
			continue;
		}
		const problems = checkAnim(text(bytes), frames);
		for (const p of problems) c.say(file, undefined, p.message, { line: p.line });
		const room = file === paths.anim(id) ? c.game.data.limits.room.animRoom : c.game.data.limits.room.idleRoom;
		if (!problems.length) {
			const size = animScript(text(bytes)).length;
			if (size > room) c.say(file, undefined, `the animation takes ${size} bytes; the game has room for ${room}`);
		}
	}
}

// Every new species belongs to the line: a new line's species reach each other by evolving, and
// an extension's reach the species they extend.
function checkLine(c: Checker, checked: Checked, ids: string[], extended: GameSpecies | undefined) {
	const into = new Map<string, Set<string>>();
	const link = (a: string, b: string) => {
		if (!into.has(a)) into.set(a, new Set());
		if (!into.has(b)) into.set(b, new Set());
		into.get(a)!.add(b);
		into.get(b)!.add(a);
	};
	for (const [id, s] of checked.species) {
		if (Array.isArray(s.evolutions)) for (const e of s.evolutions as Evolution[]) if (isObject(e) && typeof e.into === "string") link(id, e.into);
	}
	const ext = checked.manifest?.extends;
	if (extended && ext && Array.isArray(ext.evolutions)) for (const e of ext.evolutions) if (isObject(e) && typeof e.into === "string") link(extended.id, e.into);
	const start = extended ? extended.id : ids[0];
	if (!start) return;
	const reached = new Set([start]);
	const queue = [start];
	while (queue.length) for (const next of into.get(queue.shift()!) ?? []) if (!reached.has(next)) reached.add(next), queue.push(next);
	for (const id of ids) {
		if (!reached.has(id)) {
			c.say(paths.species(id), "evolutions", extended
				? `${id} isn't joined to ${extended.id}'s line: nothing evolves into it, and it doesn't evolve into ${extended.id}`
				: `${id} isn't joined to ${ids[0]}'s line by any evolution`);
		}
	}
	// Exactly one first stage in a new line: the species nothing evolves into.
	if (!extended) {
		const targets = new Set([...checked.species.values()].flatMap((s) => (Array.isArray(s.evolutions) ? s.evolutions.map((e) => e.into) : [])));
		const firsts = ids.filter((id) => !targets.has(id));
		if (firsts.length > 1) c.say(paths.manifest, "species", `a line starts with one species; nothing evolves into ${list(firsts)}`);
	}
}

// The members of an existing species' line: everything it evolves from or into.
export function lineOf(game: Game, species: string): Set<string> {
	const near = new Map<string, Set<string>>();
	for (const s of game.data.species) {
		for (const t of s.evolvesInto) {
			if (!near.has(s.id)) near.set(s.id, new Set());
			if (!near.has(t)) near.set(t, new Set());
			near.get(s.id)!.add(t);
			near.get(t)!.add(s.id);
		}
	}
	const line = new Set([species]);
	const queue = [species];
	while (queue.length) for (const n of near.get(queue.shift()!) ?? []) if (!line.has(n)) line.add(n), queue.push(n);
	return line;
}

function checkStarter(c: Checker, mf: string, m: Partial<Manifest> & Record<string, Json>, ids: string[], checked: Checked, extended: GameSpecies | undefined) {
	const g = c.game;
	const st = m.starter as Json;
	if (!isObject(st)) {
		c.say(mf, "starter", "the starter is missing: { \"species\": ..., and its choices }");
		return;
	}
	c.fields(mf, "starter", st, STARTER_FIELDS);
	const species = st.species;
	let existing: GameSpecies | undefined;
	let custom: Species | undefined;
	if (m.kind === "existing") {
		if (typeof species === "string" && g.species.has(species)) existing = g.species.get(species);
		else if (species === undefined || species === "") c.say(mf, "starter.species", "pick the starter");
		else c.say(mf, "starter.species", `${JSON.stringify(species)} isn't one of the game's species (by constant: BULBASAUR, MR__MIME, ...)`);
	} else {
		const line = extended ? lineOf(g, extended.id) : new Set<string>();
		if (typeof species === "string" && ids.includes(species)) custom = checked.species.get(species);
		else if (typeof species === "string" && line.has(species)) existing = g.species.get(species);
		else if ((species === undefined || species === "") && (m.kind === "new-line" || extended)) {
			c.say(mf, "starter.species", ids.length || extended ? "pick the starter" : "add a Pokémon, then pick it as the starter");
		} else if (m.kind === "new-line" || extended) {
			const choices = [...ids, ...line];
			c.say(mf, "starter.species", `${JSON.stringify(species) ?? "nothing"}: the starter is one of the line's species (${list(choices)})`);
		}
	}

	let genderless = false;
	let ratio: string | undefined;
	let formMove: string | undefined;
	if (existing) {
		ratio = existing.gender;
		if (st.form !== undefined) {
			const forms = existing.forms ?? [];
			if (!forms.length) c.say(mf, "starter.form", `${existing.id} has no forms; leave form out`);
			else if (c.oneOf(mf, "starter.form", st.form, forms.map((f) => f.id), `one of ${existing.id}'s forms`)) {
				genderless = !!forms.find((f) => f.id === st.form)?.genderless;
				formMove = forms.find((f) => f.id === st.form)?.move;
			}
		}
		if (st.shine === "alt-shiny" && !existing.altShiny) c.say(mf, "starter.shine", `${existing.id} has no alternate shiny colors`);
	} else {
		if (st.form !== undefined) c.say(mf, "starter.form", "a custom Pokémon has no forms; leave form out");
		if (st.shine === "alt-shiny") c.say(mf, "starter.shine", "a custom Pokémon has no alternate shiny colors");
		ratio = custom?.gender;
	}
	if (st.shine !== undefined) c.oneOf(mf, "starter.shine", st.shine, SHINES, "normal, shiny or alt-shiny");

	if (st.nickname !== undefined) {
		c.text(mf, "starter.nickname", st.nickname, g.data.limits.nicknameLength, new Set(g.data.nicknameChars), "a nickname", true);
	}

	const twoGenders = ratio && !["GENDER_F0", "GENDER_F100", "GENDER_UNKNOWN"].includes(ratio) && !genderless;
	if (st.gender !== undefined && c.oneOf(mf, "starter.gender", st.gender, GENDERS, "male or female") && ratio && !twoGenders) {
		const name = existing?.id ?? species;
		c.say(mf, "starter.gender", genderless ? "this form has no gender; leave gender out" : `${name} ${ratio === "GENDER_F0" ? "is always male" : ratio === "GENDER_F100" ? "is always female" : "has no gender"}; leave gender out`);
	}
	const dvs = st.dvs;
	if (dvs !== undefined) {
		if (!isObject(dvs)) c.say(mf, "starter.dvs", `four numbers: ${list(DV_KEYS)}`);
		else {
			c.fields(mf, "starter.dvs", dvs, [...DV_KEYS]);
			const ok = DV_KEYS.every((k) => c.int(mf, `starter.dvs.${k}`, dvs[k], 0, 15, "a DV"));
			// The game makes a mon male when (Attack DV << 4 | Speed DV) is above its gender ratio.
			const ratioValue = g.data.genderRatios.find((r) => r.id === ratio)?.value;
			if (ok && twoGenders && (st.gender === "male" || st.gender === "female") && ratioValue !== undefined) {
				const male = (((dvs.attack as number) << 4) | (dvs.speed as number)) > ratioValue;
				if (male !== (st.gender === "male")) {
					c.say(mf, "starter.dvs", `these Attack and Speed DVs make it ${male ? "male" : "female"}, not ${st.gender}; raise or lower the Attack DV, or leave the DVs to the injector`);
				}
			}
		}
	}
	if (st.item !== undefined && c.oneOf(mf, "starter.item", st.item, new Set(g.items.keys()), "one of the game's items") && !g.items.get(st.item)!.holdable) {
		c.say(mf, "starter.item", `${st.item} can't be held`);
	}
	if (st.ball !== undefined && c.oneOf(mf, "starter.ball", st.ball, new Set(g.items.keys()), "one of the game's items") && !g.items.get(st.ball)!.ball) {
		c.say(mf, "starter.ball", `${st.ball} isn't a ball`);
	}
	// A form that hangs on a move: without the move the game would take the form away
	if (formMove && !(Array.isArray(st.moves) && st.moves.includes(formMove))) {
		c.say(mf, "starter.moves", `the ${String(st.form)} knows ${formMove}: choose its moves, with ${formMove} among them`);
	}
	if (st.moves !== undefined) {
		c.moves(mf, "starter.moves", st.moves);
		if (Array.isArray(st.moves) && (st.moves.length < 1 || st.moves.length > MAX_MOVES)) c.say(mf, "starter.moves", `1 to ${MAX_MOVES} moves`);
	} else if (custom && Array.isArray(custom.learnset)) {
		const level = g.data.limits.starterLevel;
		if (!custom.learnset.some((r) => Array.isArray(r) && isInt(r[0]) && r[0] <= level)) {
			c.say(mf, "starter.moves", `${species} learns nothing by level ${level}, so it would start with no moves: give it a move at level ${level} or below, or pick its moves`);
		}
	}
}
