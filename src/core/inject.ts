// Injection: a pack written into a patched ROM of a known release, by its injection map.
//
// Each of the pack's species takes a new species slot (NEW_MON_1 onward, in the pack's order): its
// fixed-width rows are rewritten in place, and everything a table points at goes into that slot's
// room, its rows repointed there. An extension rewrites its existing species' evolutions into the
// extension room of their bank, or, for a new first stage, the line's breeding rows. Last, the
// starter record and the global checksum. Nothing is written outside the bytes the map allows.

import { encodeName, evolutionRow, Values, animScript, baseData, cry, cryRow, SILENT_CRY, dexEntry, eggMoves, evosAttacks, palettes, starterDvs } from "./encode.ts";
import type { Game } from "./game.ts";
import { backTiles, bitmasksBlock, dimensions, footprintTiles, framesBlock, front, iconTiles, picPalette, TILE_SIZE } from "./gfx.ts";
import { compressLiteral } from "./lz.ts";
import { blockOf, roomOf, row, type InjectionMap, type Room, type RoomName, type TableName } from "./map.ts";
import { paths, text, type PackFiles } from "./pack.ts";
import type { Image } from "./png.ts";
import { validatePack } from "./validate.ts";

export const GLOBAL_CHECKSUM = 0x14e;
const DEFAULT_ITEM = "BERRY";
const DEFAULT_BALL = "POKE_BALL";
const NO_CRY_PITCH = 0;
const PLAIN_CRY_LENGTH = 0x100; // a cry's notes at the lengths written
// What a front plays when the pack gives no animation: none, the still pic only, whatever frames it has
export const STILL_ANIM = "\tframe 0, 08\n\tendanim\n";
export const STILL_IDLE = "\tframe 0, 06\n\tendanim\n";

export class InjectError extends Error {}

export type RomCheck = { ok: true } | { ok: false; reason: "size" | "injected" | "unknown"; message: string };

export async function sha1(bytes: Uint8Array): Promise<string> {
	const hash = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes as Uint8Array<ArrayBuffer>));
	return [...hash].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Whether this is the release's patched ROM, untouched.
export async function checkRom(rom: Uint8Array, map: InjectionMap, release: string): Promise<RomCheck> {
	if (rom.length !== map.size) {
		return { ok: false, reason: "size", message: `this file is ${rom.length} bytes; a patched Crystal Crunch ${release} ROM is ${map.size}` };
	}
	if ((await sha1(rom)) === map.sha1) return { ok: true };
	const outside = rom.slice();
	for (const w of map.writable) outside.fill(0, w.offset, w.offset + w.length);
	outside.fill(0, GLOBAL_CHECKSUM, GLOBAL_CHECKSUM + 2);
	if ((await sha1(outside)) === map.sha1Outside) {
		return { ok: false, reason: "injected", message: `this ROM already has a starter injected; patch a fresh copy of Crystal Crunch ${release} and inject into that` };
	}
	return { ok: false, reason: "unknown", message: `this isn't a Crystal Crunch ${release} ROM, patched and untouched; patch your Pokémon Crystal ROM with the ${release} patch first` };
}

export function fixGlobalChecksum(rom: Uint8Array) {
	let sum = 0;
	for (let i = 0; i < rom.length; i++) if (i !== GLOBAL_CHECKSUM && i !== GLOBAL_CHECKSUM + 1) sum += rom[i]!;
	rom[GLOBAL_CHECKSUM] = (sum >> 8) & 0xff;
	rom[GLOBAL_CHECKSUM + 1] = sum & 0xff;
}

class Writer {
	readonly rom: Uint8Array;
	readonly map: InjectionMap;

	constructor(rom: Uint8Array, map: InjectionMap) {
		this.rom = rom;
		this.map = map;
	}

	put(offset: number, bytes: ArrayLike<number>, what: string) {
		const end = offset + bytes.length;
		if (!this.map.writable.some((w) => w.offset <= offset && end <= w.offset + w.length)) {
			throw new InjectError(`${what} would be written outside the bytes this release keeps for injecting`);
		}
		this.rom.set(bytes, offset);
	}

	row(table: TableName, index: number, bytes: ArrayLike<number>) {
		const width = blockOf(this.map, table, index).width;
		if (bytes.length > width) throw new InjectError(`${table}: ${bytes.length} bytes for a ${width}-byte row`);
		this.put(row(this.map, table, index), bytes, table);
	}

	room(room: Room, bytes: Uint8Array, what: string) {
		if (bytes.length > room.size) throw new InjectError(`${what} takes ${bytes.length} bytes; its room holds ${room.size}`);
		this.put(room.offset, bytes, what);
	}

	slotRoom(name: RoomName, slot: number, bytes: Uint8Array, what: string): Room {
		const room = roomOf(this.map, name, slot);
		this.room(room, bytes, what);
		return room;
	}
}

const dw = (address: number) => [address & 0xff, address >> 8];
const dba = (r: { bank: number; address: number }) => [r.bank, ...dw(r.address)];

export interface Injected {
	rom: Uint8Array;
	// Which slot each of the pack's species took
	slots: { id: string; slot: string; index: number }[];
}

export async function inject(original: Uint8Array, map: InjectionMap, game: Game, files: PackFiles, release: string): Promise<Injected> {
	const check = await checkRom(original, map, release);
	if (!check.ok) throw new InjectError(check.message);
	const checked = validatePack(files, game);
	if (checked.problems.length) {
		throw new InjectError(`the pack has ${checked.problems.length} problem(s); the first: ${checked.problems[0]!.file}: ${checked.problems[0]!.message}`);
	}
	const manifest = checked.manifest!;
	const ids = manifest.species ?? [];
	if (ids.length > map.slots.length) throw new InjectError(`${ids.length} species; this release has ${map.slots.length} slots`);
	const slotOf = new Map(ids.map((id, i) => [id, map.slots[i]!.index]));
	const v = new Values(game, slotOf);
	const rom = original.slice();
	const w = new Writer(rom, map);
	const read = (offset: number) => rom[offset]! | (rom[offset + 1]! << 8);
	const image = (file: string) => checked.images.get(file) as Image;

	// Which species each one first comes from, for breeding: the line's first stage
	const comesFrom = new Map<string, string>();
	for (const id of ids) for (const e of checked.species.get(id)!.evolutions) comesFrom.set(e.into, id);
	const ext = manifest.extends;
	if (ext?.adds === "evolutions") for (const e of ext.evolutions ?? []) comesFrom.set(e.into, ext.species);
	const firstStage = (id: string): number => {
		const from = comesFrom.get(id);
		if (from === undefined) return v.species(id);
		if (!slotOf.has(from)) return read(row(map, "firstStages", v.species(from))); // an existing species' own
		return firstStage(from);
	};

	ids.forEach((id, i) => {
		const slot = i + 1;
		const index = slotOf.get(id)!;
		const s = checked.species.get(id)!;
		const what = (piece: string) => `${id}'s ${piece}`;

		// The pics
		const frontImage = image(paths.front(id));
		const backImage = image(paths.back(id));
		const palette = picPalette([frontImage, backImage]);
		const f = front(frontImage, palette);
		const limit = game.data.limits.room;
		if (f.graphics.length / TILE_SIZE > limit.frontTiles) throw new InjectError(`${what("front")} has ${f.graphics.length / TILE_SIZE} different tiles; the room holds ${limit.frontTiles}`);
		const frontRoom = w.slotRoom("front", slot, compressLiteral(f.graphics), what("front"));
		const backRoom = w.slotRoom("back", slot, compressLiteral(backTiles(backImage, palette)), what("back"));
		w.row("pics", index, [...dba(frontRoom), ...dba(backRoom)]);
		const bitmaskRoom = w.slotRoom("bitmask", slot, bitmasksBlock(f), what("bitmasks"));
		w.row("bitmasks", index, dw(bitmaskRoom.address));
		const framesRoom = roomOf(map, "frames", slot);
		w.room(framesRoom, framesBlock(f, framesRoom.address), what("frames"));
		w.row("frames", index, dba(framesRoom));
		const animFile = files.get(paths.anim(id));
		const idleFile = files.get(paths.animIdle(id));
		const animRoom = w.slotRoom("anim", slot, animScript(animFile ? text(animFile) : STILL_ANIM), what("animation"));
		w.row("anims", index, dw(animRoom.address));
		const idleRoom = w.slotRoom("idle", slot, animScript(idleFile ? text(idleFile) : STILL_IDLE), what("idle animation"));
		w.row("idles", index, dw(idleRoom.address));

		// The data
		w.row("names", index, encodeName(game, s.name, blockOf(map, "names", index).width));
		const baseRow = row(map, "baseData", index);
		w.row("baseData", index, baseData(v, map.baseData, s, dimensions(frontImage), rom.slice(baseRow, baseRow + map.baseData.size!)));
		const evosRoom = w.slotRoom("evosAttacks", slot, evosAttacks(v, s.evolutions, s.learnset), what("evolutions and moves"));
		if (blockOf(map, "evosAttacks", index).bank !== evosRoom.bank) throw new InjectError("the evolutions room isn't in its table's bank");
		w.row("evosAttacks", index, dw(evosRoom.address));
		const eggRoom = w.slotRoom("eggMoves", slot, eggMoves(v, s.egg_moves), what("egg moves"));
		if (blockOf(map, "eggMoves", index).bank !== eggRoom.bank) throw new InjectError("the egg moves room isn't in its table's bank");
		w.row("eggMoves", index, dw(eggRoom.address));
		const dexRoom = w.slotRoom("dexEntry", slot, dexEntry(game, s.dex), what("Pokédex entry"));
		w.row("dexEntries", index, dba(dexRoom));
		w.row("palettes", index, palettes([palette[1], palette[2]], s.shiny));
		if ("custom" in s.cry || "silent" in s.cry) {
			// Its own notes (or none), played through its slot's own cry
			const cryRoom = roomOf(map, "cry", slot);
			const notes = "silent" in s.cry ? SILENT_CRY : text(files.get(paths.cry(id))!);
			w.room(cryRoom, cry(game, notes, cryRoom.address), what("cry"));
			w.row("cries", index, cryRow(map.cryNewMon1 + slot - 1, NO_CRY_PITCH, PLAIN_CRY_LENGTH));
		} else w.row("cries", index, cryRow(v.of("cry", s.cry.base), s.cry.pitch, s.cry.length));
		const iconRoom = w.slotRoom("icon", slot, iconTiles(image(paths.icon(id))), what("icon"));
		w.row("icons", index, dw(iconRoom.address));
		w.row("iconPaletteOrders", index, [s.icon_palette_order.reduce((a, flag) => a | v.of("icon palette order", flag), 0)]);
		w.row("footprints", index, footprintTiles(image(paths.footprint(id))));
		w.row("firstStages", index, dw(firstStage(id)));
	});

	// An extension
	if (ext) {
		const base = v.species(ext.species);
		if (ext.adds === "evolutions") {
			const pointer = row(map, "evosAttacks", base);
			const block = blockOf(map, "evosAttacks", base);
			const start = block.bank * 0x4000 + read(pointer) - 0x4000;
			// Its evolutions, then the new ones, then its moves as they are
			const short = new Set(["EVOLVE_LEVEL", "EVOLVE_HAPPINESS"].map((m) => v.of("evolution method", m)));
			let at = start;
			while (rom[at]) at += short.has(rom[at]!) ? 4 : 5;
			const evolutions = rom.slice(start, at);
			const movesStart = at + 1;
			at = movesStart;
			while (rom[at]) at += 3;
			const moves = rom.slice(movesStart, at + 1);
			const added = (ext.evolutions ?? []).flatMap((e) => evolutionRow(v, e));
			const room = map.extensionRooms.find((r) => r.bank === block.bank);
			if (!room) throw new InjectError(`no extension room in ${ext.species}'s bank`);
			w.room(room, Uint8Array.from([...evolutions, ...added, 0, ...moves]), `${ext.species}'s evolutions`);
			w.put(pointer, dw(room.address), `${ext.species}'s evolutions pointer`);
		} else {
			// A new first stage: eggs of the line hatch it
			const baby = ids.find((id) => checked.species.get(id)!.evolutions.some((e) => e.into === ext.species));
			const line = map.firstStageLines[ext.species];
			if (!line) throw new InjectError(`the map has no breeding rows for ${ext.species}'s line`);
			if (baby) for (const member of line) w.row("firstStages", member, dw(v.species(baby)));
		}
	}

	// The starter
	const st = manifest.starter;
	const starterIndex = v.species(st.species);
	const masks = game.data.formMasks;
	const shine = st.shine === "shiny" ? masks.shiny : st.shine === "alt-shiny" ? masks.shiny | masks.altShiny : 0;
	const ratioId = slotOf.has(st.species) ? checked.species.get(st.species)!.gender : game.species.get(st.species)?.gender;
	const ratio = ratioId === undefined ? undefined : v.of("gender", ratioId);
	const twoGenders = ratioId !== undefined && !["GENDER_F0", "GENDER_F100", "GENDER_UNKNOWN"].includes(ratioId);
	const moves = (st.moves ?? []).map((m) => v.of("move", m));
	const nicknameLength = map.starter.rival.offset - map.starter.nickname.offset;
	const put = (field: keyof InjectionMap["starter"], bytes: number[]) => w.put(map.starter[field].offset, bytes, `the starter's ${field}`);
	put("species", dw(starterIndex));
	put("form", [(st.form ? v.of("form", st.form) : 0) | shine]);
	put("item", dw(v.item(st.item ?? DEFAULT_ITEM)));
	put("dvs", starterDvs(st, twoGenders ? ratio : undefined));
	put("moves", [0, 1, 2, 3].flatMap((i) => dw(moves[i] ?? 0)));
	put("nickname", encodeName(game, st.nickname ?? "", nicknameLength));
	put("rival", dw(v.of("species", manifest.rival)));
	put("ball", dw(v.item(st.ball ?? DEFAULT_BALL)));

	fixGlobalChecksum(rom);
	return { rom, slots: ids.map((id, i) => ({ id, slot: map.slots[i]!.id, index: map.slots[i]!.index })) };
}

