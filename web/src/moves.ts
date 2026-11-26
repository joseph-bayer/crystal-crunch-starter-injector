// What the page works out for the starter: its stats at level 5 and how it could know each move.

import type { Game } from "../../src/core/game.ts";

export interface Dvs {
	attack: number;
	defense: number;
	speed: number;
	special: number;
}

export interface Stats {
	hp: number;
	attack: number;
	defense: number;
	speed: number;
	spAtk: number;
	spDef: number;
}

// Gen 2's formula at a level, with no stat experience yet; HP's DV is made of the others' low bits.
export function statsAt(level: number, base: number[], d: Dvs): Stats {
	const hpDv = ((d.attack & 1) << 3) | ((d.defense & 1) << 2) | ((d.speed & 1) << 1) | (d.special & 1);
	const stat = (b: number, dv: number) => Math.floor(((b + dv) * 2 * level) / 100) + 5;
	return {
		hp: Math.floor(((base[0]! + hpDv) * 2 * level) / 100) + level + 10,
		attack: stat(base[1]!, d.attack),
		defense: stat(base[2]!, d.defense),
		speed: stat(base[3]!, d.speed),
		spAtk: stat(base[4]!, d.special),
		spDef: stat(base[5]!, d.special),
	};
}

// How a species learns a move: a level, a TM or HM, from the tutor, as an egg move; none of them
// means it can't learn it (it can still be picked).
export interface Mark {
	level?: number;
	machine?: "tm" | "hm";
	tutor?: boolean;
	egg?: boolean;
}

export function moveMarks(game: Game, learnset: [number, string][], tmhm: string[], eggMoves: string[]): Map<string, Mark> {
	const marks = new Map<string, Mark>();
	const get = (m: string) => marks.get(m) ?? (marks.set(m, {}), marks.get(m)!);
	for (const [level, move] of learnset) {
		const mark = get(move);
		if (mark.level === undefined || level < mark.level) mark.level = level;
	}
	for (const move of tmhm) {
		const t = game.teachable.get(move);
		if (!t) continue;
		if (t.kind === "tutor") get(move).tutor = true;
		else get(move).machine = t.kind;
	}
	for (const move of eggMoves) get(move).egg = true;
	return marks;
}

// The species a game species first comes from, for its egg moves.
export function firstStageOf(game: Game, species: string): string {
	for (const s of game.data.species) if (s.evolvesInto.includes(species)) return firstStageOf(game, s.id);
	return species;
}

// The moves a species knows at a level, as the game fills a new mon's moves: its last four.
export function movesAt(learnset: [number, string][], level: number): string[] {
	const known: string[] = [];
	for (const [l, move] of learnset) {
		if (l > level || known.includes(move)) continue;
		known.push(move);
		if (known.length > 4) known.shift();
	}
	return known;
}
