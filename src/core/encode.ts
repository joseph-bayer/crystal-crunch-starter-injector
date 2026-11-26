// A pack's data as the game's bytes: the same layouts the build's macros write (base data, the
// evolutions-and-moves block, egg moves, the Pokédex entry, palettes, the cry row, animation
// scripts and cry notes), and the starter record (engine/events/injected_starter.asm).

import { parseAsm, parseNumber, resolveLabel } from "./asm.ts";
import type { Game } from "./game.ts";
import type { Color5 } from "./gfx.ts";
import { packColor } from "./gfx.ts";
import type { Evolution, Species, Starter } from "./pack.ts";

export const EVOLVE_TRADE_NO_ITEM = 0xffff;
export const MAX_DV = 15;

const word = (v: number) => [v & 0xff, (v >> 8) & 0xff];

// Looks up a game constant's value, failing loudly: the validator has already passed the pack.
export class Values {
	readonly game: Game;
	readonly #lists: Map<string, Map<string, number>> = new Map();
	// A pack's own species, by id: the index of the slot each one takes.
	readonly slots: Map<string, number>;

	constructor(game: Game, slots: Map<string, number> = new Map()) {
		this.game = game;
		this.slots = slots;
		const d = game.data;
		const add = (name: string, list: { id: string; value: number }[]) => this.#lists.set(name, new Map(list.map((c) => [c.id, c.value])));
		add("type", d.types);
		add("move", d.moves);
		add("item", d.items);
		add("growth", d.growthRates);
		add("gender", d.genderRatios);
		add("egg group", d.eggGroups);
		add("evolution method", d.evolutionMethods);
		add("happiness trigger", d.happinessTriggers);
		add("stat trigger", d.statTriggers);
		add("cry", d.cries);
		add("icon palette", d.iconPalettes);
		add("icon palette order", d.iconPaletteOrderFlags);
		add("species", d.species);
		add("form", d.species.flatMap((s) => s.forms ?? []));
	}

	of(kind: string, id: string): number {
		const v = this.#lists.get(kind)?.get(id);
		if (v === undefined) throw new Error(`no ${kind} ${id}`);
		return v;
	}

	// A species named in a pack: one of its own (by id) or the game's (by constant).
	species(id: string): number {
		return this.slots.get(id) ?? this.of("species", id);
	}

	item(id: string | undefined): number {
		return id === undefined || id === "NO_ITEM" ? 0 : this.of("item", id);
	}
}

// Text in the game's characters, longest match first ("'s" is one character).
export function encodeText(game: Game, text: string): number[] {
	const map = game.data.charmap;
	const long = Object.keys(map).filter((k) => k.length > 1).sort((a, b) => b.length - a.length);
	const out: number[] = [];
	for (let i = 0; i < text.length;) {
		const multi = long.find((k) => text.startsWith(k, i));
		const key = multi ?? text[i]!;
		const v = map[key];
		if (v === undefined) throw new Error(`the game has no character ${JSON.stringify(key)}`);
		out.push(v);
		i += key.length;
	}
	return out;
}

export function encodeName(game: Game, name: string, length: number): number[] {
	const out = encodeText(game, name);
	const end = game.data.charmap["@"]!;
	while (out.length < length) out.push(end);
	return out;
}

const STATS = ["hp", "attack", "defense", "speed", "sp_attack", "sp_defense"] as const;

// What a custom species gets where its value can't matter: it's never wild, in a trainer's party or
// in a link battle, so nobody catches it, defeats it or finds it holding something. The catch rate is
// the Johto starters'.
export const CUSTOM_CATCH_RATE = 45;
export const CUSTOM_BASE_EXP = 64;

// One EV point in the species' highest base stat (the first of them, in the game's order, on a tie).
export function evYield(base: Species["base"]): Record<(typeof STATS)[number], number> {
	const top = STATS.reduce((best, k) => (base[k] > base[best] ? k : best), STATS[0]);
	return Object.fromEntries(STATS.map((k) => [k, k === top ? 1 : 0])) as Record<(typeof STATS)[number], number>;
}

// A species' base data row (data/pokemon/base_stats/*.asm), its first byte kept as it is.
export function baseData(v: Values, layout: Record<string, number>, s: Species, picSize: number, keep: Uint8Array): Uint8Array {
	const out = Uint8Array.from(keep);
	const put = (field: string, bytes: number[]) => out.set(bytes, layout[field]!);
	put("stats", STATS.map((k) => s.base[k]));
	const e = evYield(s.base);
	put("evs", [(e.hp << 6) | (e.attack << 4) | (e.defense << 2) | e.speed, (e.sp_attack << 6) | (e.sp_defense << 4)]);
	const types = s.types.map((t) => v.of("type", t));
	put("types", [types[0]!, types[1] ?? types[0]!]);
	put("catchRate", [CUSTOM_CATCH_RATE]);
	put("exp", [CUSTOM_BASE_EXP]);
	put("items", [...word(v.item("NO_ITEM")), ...word(v.item("NO_ITEM"))]);
	put("gender", [v.of("gender", s.gender)]);
	put("eggSteps", [s.hatch_cycles]);
	put("picSize", [picSize]);
	put("frontpic", [0, 0]);
	put("backpic", [0, 0]);
	put("growthRate", [v.of("growth", s.growth)]);
	const eggs = s.egg_groups.map((g) => v.of("egg group", g));
	put("eggGroups", [(eggs[0]! << 4) | (eggs[1] ?? eggs[0]!)]);
	const tmhm = new Array<number>(layout.size! - layout.tmhm!).fill(0);
	for (const move of s.tmhm) {
		const bit = v.game.teachable.get(move)!.bit;
		tmhm[bit >> 3]! |= 1 << (bit & 7);
	}
	put("tmhm", tmhm);
	return out;
}

// One evolution row. A pack's EVOLVE_ITEM_GENDER is the ROM's EVOLVE_ITEM_MALE or _FEMALE.
export function evolutionRow(v: Values, e: Evolution): number[] {
	const into = word(v.species(e.into));
	switch (e.method) {
		case "EVOLVE_LEVEL":
			return [v.of("evolution method", e.method), e.level!, ...into];
		case "EVOLVE_ITEM":
			return [v.of("evolution method", e.method), ...word(v.item(e.item)), ...into];
		case "EVOLVE_ITEM_GENDER": {
			const method = e.gender === "male" ? "EVOLVE_ITEM_MALE" : "EVOLVE_ITEM_FEMALE";
			return [v.of("evolution method", method), ...word(v.item(e.item)), ...into];
		}
		case "EVOLVE_TRADE":
			return [v.of("evolution method", e.method), ...word(e.item ? v.item(e.item) : EVOLVE_TRADE_NO_ITEM), ...into];
		case "EVOLVE_HAPPINESS":
			return [v.of("evolution method", e.method), v.of("happiness trigger", e.time!), ...into];
		case "EVOLVE_STAT":
			return [v.of("evolution method", e.method), e.level!, v.of("stat trigger", e.stat!), ...into];
		default:
			throw new Error(`no evolution method ${e.method}`);
	}
}

// The evolutions, 0, the level-up moves (level, move), 0.
export function evosAttacks(v: Values, evolutions: Evolution[], learnset: [number, string][]): Uint8Array {
	const out: number[] = [];
	for (const e of evolutions) out.push(...evolutionRow(v, e));
	out.push(0);
	for (const [level, move] of learnset) out.push(level, ...word(v.of("move", move)));
	out.push(0);
	return Uint8Array.from(out);
}

export function eggMoves(v: Values, moves: string[]): Uint8Array {
	return Uint8Array.from([...moves.flatMap((m) => word(v.of("move", m))), 0xff, 0xff]);
}

// The Pokédex entry: category, height (feet * 100 + inches), weight (tenths of a pound), then two
// pages of lines, each line after the first on a page preceded by <NEXT>, each page ending in "@".
export function dexEntry(game: Game, dex: Species["dex"]): Uint8Array {
	const end = game.data.charmap["@"]!;
	const next = game.data.charmap["<NEXT>"]!;
	const out = [...encodeText(game, dex.category), end];
	out.push(...word(dex.height.feet * 100 + dex.height.inches), ...word(Math.round(dex.weight * 10)));
	for (let page = 0; page < 2; page++) {
		(dex.text[page] ?? []).forEach((line, i) => {
			if (i) out.push(next);
			out.push(...encodeText(game, line));
		});
		out.push(end);
	}
	return Uint8Array.from(out);
}

// The palettes row: the pic's two colors, then the shiny two.
export function palettes(normal: [Color5, Color5], shiny: Color5[]): Uint8Array {
	return Uint8Array.from([...normal, ...shiny.slice(0, 2)].flatMap((c) => word(packColor(c))));
}

export function cryRow(cry: number, pitch: number, length: number): Uint8Array {
	return Uint8Array.from([...word(cry), ...word(pitch & 0xffff), ...word(length)]);
}

// A pic animation script (gfx/pokemon/*/anim.asm): frame, setrepeat, dorepeat, endanim.
export function animScript(source: string): Uint8Array {
	const out: number[] = [];
	for (const l of parseAsm(source)) {
		if (!l.command) continue;
		const n = l.args.map((a) => parseNumber(a)!);
		switch (l.command) {
			case "frame": out.push(n[0]!, n[1]!); break;
			case "setrepeat": out.push(0xfe, n[0]!); break;
			case "dorepeat": out.push(0xfd, n[0]!); break;
			case "endanim": out.push(0xff); break;
			default: throw new Error(`${l.command} isn't an animation command`);
		}
	}
	return Uint8Array.from(out);
}

const envelope = (volume: number, fade: number) => (volume << 4) | (fade < 0 ? 8 | -fade : fade);

// A custom cry (audio/cries.asm's commands), assembled at `address`: labels become addresses there.
// A cry that plays nothing: one channel that ends at once.
export const SILENT_CRY = "\tchannel_count 1\n\tchannel 5, Silent_Ch5\nSilent_Ch5:\n\tsound_ret\n";

export function cry(game: Game, source: string, address: number): Uint8Array {
	const cmd = game.data.cryCommands;
	const lines = parseAsm(source);
	const emit = (labels: Map<string, number>): number[] => {
		const out: number[] = [];
		let channels = 0;
		const at = (ref: string, scope: string) => {
			const a = labels.get(resolveLabel(ref, scope));
			return word(a ?? 0);
		};
		for (const l of lines) {
			for (const name of l.labels) labels.set(name, address + out.length);
			if (!l.command) continue;
			const n = (i: number) => parseNumber(l.args[i]!)!;
			switch (l.command) {
				case "channel_count": channels = n(0) - 1; break;
				case "channel": out.push(((channels << 2) << 4) | (n(0) - 1), ...at(l.args[1]!, l.scope)); channels = 0; break;
				case "square_note": out.push(n(0), envelope(n(1), n(2)), ...word(n(3))); break;
				case "noise_note": out.push(n(0), envelope(n(1), n(2)), n(3)); break;
				case "duty_cycle_pattern": out.push(cmd.duty_cycle_pattern!, (n(0) << 6) | (n(1) << 4) | (n(2) << 2) | n(3)); break;
				case "duty_cycle": out.push(cmd.duty_cycle!, n(0)); break;
				case "pitch_sweep": out.push(cmd.pitch_sweep!, envelope(n(0), n(1))); break;
				case "pitch_offset": out.push(cmd.pitch_offset!, (n(0) >> 8) & 0xff, n(0) & 0xff); break;
				case "sound_loop": out.push(cmd.sound_loop!, n(0), ...at(l.args[1]!, l.scope)); break;
				case "sound_call": out.push(cmd.sound_call!, ...at(l.args[0]!, l.scope)); break;
				case "sound_jump": out.push(cmd.sound_jump!, ...at(l.args[0]!, l.scope)); break;
				case "sound_ret": out.push(cmd.sound_ret!); break;
				default: throw new Error(`${l.command} isn't a cry command`);
			}
		}
		return out;
	};
	// Twice: the first pass finds where each label lands.
	const labels = new Map<string, number>();
	emit(labels);
	return Uint8Array.from(emit(labels));
}

// The DVs: the pack's, or random ones, as Elm's starters have, giving the gender the pack names (the
// game makes a mon male when Attack DV << 4 | Speed DV is above its gender ratio).
export function starterDvs(starter: Starter, ratio: number | undefined, random: () => number = Math.random): [number, number] {
	if (starter.dvs) {
		const d = starter.dvs;
		return [(d.attack << 4) | d.defense, (d.speed << 4) | d.special];
	}
	const roll = () => Math.floor(random() * (MAX_DV + 1));
	for (;;) {
		const [attack, defense, speed, special] = [roll(), roll(), roll(), roll()];
		const male = ((attack << 4) | speed) > (ratio ?? -1);
		if (!starter.gender || ratio === undefined || male === (starter.gender === "male")) {
			return [(attack << 4) | defense, (speed << 4) | special];
		}
	}
}
