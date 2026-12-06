// A release's game data, as crystal-crunch's utils/export_injector_data.py writes it (game.json).

export const GAME_FORMAT = 2;
// Format 1 kept each release's art whole; format 2 stores only what changed (see GameArt).
const READABLE_FORMATS = [1, GAME_FORMAT];

export interface Constant {
	id: string;
	value: number;
}

export interface NamedConstant extends Constant {
	name: string;
}

export interface GameItem extends NamedConstant {
	holdable: boolean;
	ball: boolean; // one a Pokémon can be caught in
}

export interface Teachable {
	move: string;
	kind: "tm" | "hm" | "tutor";
	number: number;
	bit: number; // its bit in the base data's TM/HM/tutor flags
}

export interface GameForm extends Constant {
	genderless?: boolean;
	// A form the game gives for knowing a move (and takes away when it's forgotten)
	move?: string;
}

// A pic's colors, 0-31 a channel: light, then dark.
export type ColorPair = [number, number, number][];

// Where the page finds a species' (or form's) art, under data/<release>/art/<folder>/, and the
// colors that differ from its PNGs'. Each file names the release whose folder holds it, since a
// release only stores the art that changed; `true` (format 1) means this release's own folder.
export interface GameArt {
	folder: string;
	front?: boolean | string;
	back?: boolean | string;
	icon?: boolean | string;
	normal?: ColorPair;
	shiny?: ColorPair | null;
	altShiny?: ColorPair | null;
}

export interface GameSpecies extends NamedConstant {
	gender: string;
	altShiny: boolean;
	evolvesInto: string[];
	forms?: GameForm[];
	base: number[]; // hp, attack, defense, speed, special attack, special defense
	learnset: [number, string][];
	eggMoves: string[];
	tmhm: string[];
	hatchCycles: number;
	iconPaletteOrder: string[];
	art: GameArt;
	formArt?: Record<string, GameArt>;
}

export interface RoomLimits {
	frontTiles: number;
	frontFrames: number;
	evolutions: number;
	levelUpMoves: number;
	eggMoves: number;
	animRoom: number;
	idleRoom: number;
	cryRoom: number;
}

export interface GameData {
	format: number;
	release: string;
	commit: string;
	limits: {
		speciesNameLength: number;
		nicknameLength: number;
		newSpeciesSlots: number;
		starterLevel: number;
		// Each new species slot's room in the ROM: what one custom Pokémon can have.
		room: RoomLimits;
	};
	// The game's characters: "#" is POKé, "'s" and the like are one character, "<NEXT>" breaks a line.
	charmap: Record<string, number>;
	formMasks: { shiny: number; altShiny: number; form: number };
	// The command bytes of the music commands a custom cry may use.
	cryCommands: Record<string, number>;
	nameChars: Record<string, number>;
	nicknameChars: string;
	types: NamedConstant[];
	moves: NamedConstant[];
	teachable: Teachable[];
	items: GameItem[];
	growthRates: Constant[];
	genderRatios: Constant[];
	eggGroups: Constant[];
	evolutionMethods: Constant[];
	happinessTriggers: Constant[];
	statTriggers: Constant[];
	cries: Constant[];
	iconPalettes: Constant[];
	iconPaletteOrderFlags: Constant[];
	species: GameSpecies[];
	// The ROM's slots for new species, in order.
	newSpecies: Constant[];
	// Art a new custom species starts with: its path under data/ (format 1: under data/<release>/)
	defaultArt: { footprint: string };
}

// A species' or form's art file, as a path under data/, or undefined if it has none.
export function artPath(release: string, art: GameArt, file: "front" | "back" | "icon"): string | undefined {
	const owner = art[file];
	if (!owner) return undefined;
	return `${owner === true ? release : owner}/art/${art.folder}/${file}.png`;
}

// A default picture's path under data/.
export function defaultArtPath(data: GameData, release: string, which: keyof GameData["defaultArt"]): string {
	const path = data.defaultArt[which];
	return data.format === 1 ? `${release}/${path}` : path;
}

// A pack's evolution methods that the ROM writes as others.
export const ROM_EVOLUTION_METHODS: Record<string, string[]> = {
	EVOLVE_ITEM_GENDER: ["EVOLVE_ITEM_MALE", "EVOLVE_ITEM_FEMALE"],
};

// Lookups the validator makes again and again, built once per game.
export class Game {
	readonly data: GameData;
	readonly types: Set<string>;
	readonly moves: Map<string, NamedConstant>;
	readonly teachable: Map<string, Teachable>;
	readonly items: Map<string, GameItem>;
	readonly species: Map<string, GameSpecies>;
	readonly growthRates: Set<string>;
	readonly genderRatios: Set<string>;
	readonly eggGroups: Set<string>;
	readonly evolutionMethods: Set<string>;
	readonly happinessTriggers: Set<string>;
	readonly statTriggers: Set<string>;
	readonly cries: Set<string>;
	readonly iconPalettes: Set<string>;
	readonly iconPaletteOrderFlags: Set<string>;
	// The fewest and most egg cycles the game's own species take
	readonly hatchCycles: { min: number; max: number };
	// The TMs, HMs and tutor moves every species that learns any of them learns (Caterpie, Ditto and
	// the like learn none), in the game's order: what a new custom species starts with
	readonly commonTeachables: string[];

	constructor(data: GameData) {
		if (!READABLE_FORMATS.includes(data.format)) {
			throw new Error(`game data format ${data.format}; this injector reads formats ${READABLE_FORMATS.join(" and ")}`);
		}
		this.data = data;
		const ids = (list: Constant[]) => new Set(list.map((c) => c.id));
		this.types = ids(data.types);
		this.moves = new Map(data.moves.map((m) => [m.id, m]));
		this.teachable = new Map(data.teachable.map((t) => [t.move, t]));
		this.items = new Map(data.items.map((i) => [i.id, i]));
		this.species = new Map(data.species.map((s) => [s.id, s]));
		this.growthRates = ids(data.growthRates);
		this.genderRatios = ids(data.genderRatios);
		this.eggGroups = ids(data.eggGroups);
		this.evolutionMethods = ids(data.evolutionMethods);
		this.happinessTriggers = ids(data.happinessTriggers);
		this.statTriggers = ids(data.statTriggers);
		this.cries = ids(data.cries);
		this.iconPalettes = ids(data.iconPalettes);
		this.iconPaletteOrderFlags = ids(data.iconPaletteOrderFlags);
		const cycles = data.species.map((s) => s.hatchCycles);
		this.hatchCycles = { min: Math.min(...cycles), max: Math.max(...cycles) };
		const teachers = data.species.filter((s) => s.tmhm.length);
		this.commonTeachables = data.teachable.map((t) => t.move).filter((m) => teachers.length > 0 && teachers.every((s) => s.tmhm.includes(m)));
	}

	// Whether this release can carry a pack's evolution method. EVOLVE_ITEM_GENDER is written into
	// the ROM as EVOLVE_ITEM_MALE or EVOLVE_ITEM_FEMALE, by the evolution's gender.
	hasEvolutionMethod(method: string): boolean {
		return (ROM_EVOLUTION_METHODS[method] ?? [method]).every((m) => this.evolutionMethods.has(m));
	}

	// The first stage of a species' line: the species nothing evolves into. A new first stage
	// goes before it.
	firstStageOf(species: string): string {
		const from = this.data.species.find((s) => s.evolvesInto.includes(species));
		return from ? this.firstStageOf(from.id) : species;
	}
}
