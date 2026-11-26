// A release's injection map (inject.json), as crystal-crunch's utils/injection_map.py writes it from
// the built ROM: where each table's rows and each new species slot's room are, and which bytes an
// injection may change.

export const MAP_FORMAT = 1;

export interface Place {
	bank: number;
	address: number; // as the game sees it, $4000-$7fff in a switchable bank
	offset: number; // in the ROM file
}

// A block of a species table: the row for species `first` is at `offset`, each `width` bytes.
export interface TableBlock extends Place {
	first: number;
	width: number;
}

// One slot's share of a room is `size` bytes; slot n's starts (n - 1) * size in.
export interface Room extends Place {
	size: number;
}

export type TableName =
	| "names" | "baseData" | "evosAttacks" | "eggMoves" | "dexEntries" | "pics" | "palettes" | "cries" | "icons"
	| "iconPaletteOrders" | "footprints" | "firstStages" | "anims" | "idles" | "bitmasks" | "frames";

export type RoomName =
	| "front" | "back" | "evosAttacks" | "eggMoves" | "anim" | "idle" | "bitmask" | "frames" | "dexEntry" | "icon" | "cry";

export interface InjectionMap {
	format: number;
	rom: string;
	size: number;
	sha1: string;
	// The ROM with every byte an injection may change, and its global checksum, zeroed: an injected
	// copy of this release still has it.
	sha1Outside: string;
	slots: { id: string; index: number }[];
	tables: Record<TableName, TableBlock[]>;
	rooms: Record<RoomName, Room>;
	// One per block of the evos table: room for one existing species' rewritten evolutions and moves.
	extensionRooms: Room[];
	// For each species a new first stage can come before: the species whose breeding row is it.
	firstStageLines: Record<string, number[]>;
	starter: Record<"species" | "form" | "item" | "dvs" | "moves" | "nickname" | "rival" | "ball" | "end", Place>;
	baseData: Record<string, number>;
	cryNewMon1: number;
	limits: Record<string, number>;
	writable: { offset: number; length: number }[];
}

export function row(map: InjectionMap, table: TableName, index: number): number {
	const block = map.tables[table].filter((b) => b.first <= index).at(-1);
	if (!block) throw new Error(`no ${table} row for species ${index}`);
	return block.offset + (index - block.first) * block.width;
}

export function blockOf(map: InjectionMap, table: TableName, index: number): TableBlock {
	return map.tables[table].filter((b) => b.first <= index).at(-1)!;
}

// Slot n's (1-based) share of a room, in the file and as the game addresses it.
export function roomOf(map: InjectionMap, room: RoomName, slot: number): Room {
	const r = map.rooms[room];
	const skip = (slot - 1) * r.size;
	return { bank: r.bank, address: r.address + skip, offset: r.offset + skip, size: r.size };
}
