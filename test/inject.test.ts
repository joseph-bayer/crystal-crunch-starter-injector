// Injecting the fixtures into crystal-crunch's built test ROM, by the map its utils/injection_map.py
// wrote for it (its tests write it to tests/.cache/injector/inject.json). Skipped without them; the
// game-side checks of the injected ROMs are crystal-crunch's tests/test_injector.py.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { animScript } from "../src/core/encode.ts";
import { checkRom, GLOBAL_CHECKSUM, inject, InjectError, STILL_ANIM, STILL_IDLE } from "../src/core/inject.ts";
import { row, type InjectionMap } from "../src/core/map.ts";
import { fixture, game, ROOT, setJson } from "./helpers.ts";

const CRUNCH = process.env.CRUNCH_DIR ?? resolve(import.meta.dirname, "../../crystal_for_friends/CrystalShireEngine-core");
const ROM = join(CRUNCH, "pokecrystal_test.gbc");
const MAP = join(CRUNCH, "tests/.cache/injector/inject.json");
const ready = existsSync(ROM) && existsSync(MAP);
const skip = ready ? false : `no built test ROM and map at ${CRUNCH} (run its tests/test_injector.py once)`;
const rom = () => new Uint8Array(readFileSync(ROM));
const map = () => JSON.parse(readFileSync(MAP, "utf8")) as InjectionMap;

test("the plain test ROM is a known release, untouched", { skip }, async () => {
	assert.deepEqual(await checkRom(rom(), map(), "2.0"), { ok: true });
});

test("the Ralts line takes the first four slots and writes only where the map allows", { skip }, async () => {
	const before = rom();
	const done = await inject(before, map(), game, fixture("ralts-line"), "2.0");
	assert.deepEqual(done.slots.map((s) => [s.id, s.slot]), [["ralts", "NEW_MON_1"], ["kirlia", "NEW_MON_2"], ["gardevoir", "NEW_MON_3"], ["gallade", "NEW_MON_4"]]);
	const allowed = (i: number) => i === GLOBAL_CHECKSUM || i === GLOBAL_CHECKSUM + 1 || map().writable.some((w) => w.offset <= i && i < w.offset + w.length);
	for (let i = 0; i < before.length; i++) if (before[i] !== done.rom[i]) assert.ok(allowed(i), `byte ${i.toString(16)} changed`);
	const check = await checkRom(done.rom, map(), "2.0");
	assert.equal(check.ok ? "ok" : check.reason, "injected");
});

test("the same pack injects the same bytes", { skip }, async () => {
	const a = await inject(rom(), map(), game, fixture("ralts-line"), "2.0");
	const b = await inject(rom(), map(), game, fixture("ralts-line"), "2.0");
	assert.deepEqual(a.rom, b.rom);
});

test("a pack with problems isn't injected", { skip }, async () => {
	const broken = setJson(fixture("ralts-line"), "species/ralts.json", (s) => (s.name = "FLETCHINDER"));
	await assert.rejects(inject(rom(), map(), game, broken, "2.0"), (e) => e instanceof InjectError && /problem/.test(e.message));
});

test("a ROM that isn't the release is refused", { skip }, async () => {
	const other = rom();
	other[0x150]! ^= 0xff;
	const check = await checkRom(other, map(), "2.0");
	assert.equal(check.ok ? "ok" : check.reason, "unknown");
	const short = rom().slice(0, 0x100000);
	const size = await checkRom(short, map(), "2.0");
	assert.equal(size.ok ? "ok" : size.reason, "size");
});

// Any of the game's lines can be extended, not only those that gain Pokémon in later games
test("any species can gain evolutions: Venusaur into the pack's species", { skip }, async () => {
	const pack = setJson(fixture("mamoswine"), "pack.json", (m) => ((m.extends.species = "VENUSAUR"), (m.starter.species = "BULBASAUR")));
	const m = map();
	const before = rom();
	const done = await inject(before, m, game, pack, "2.0");
	const venusaur = game.species.get("VENUSAUR")!.value;
	const pointer = row(m, "evosAttacks", venusaur);
	const address = done.rom[pointer]! | (done.rom[pointer + 1]! << 8);
	const bank = m.tables.evosAttacks.filter((b) => b.first <= venusaur).at(-1)!.bank;
	assert.equal(address, m.extensionRooms.find((r) => r.bank === bank)!.address, "Venusaur's evolutions are read from its bank's extension room");
	const allowed = (i: number) => i === GLOBAL_CHECKSUM || i === GLOBAL_CHECKSUM + 1 || m.writable.some((w) => w.offset <= i && i < w.offset + w.length);
	for (let i = 0; i < before.length; i++) if (before[i] !== done.rom[i]) assert.ok(allowed(i), `byte ${i.toString(16)} changed`);
});

test("a new first stage before any line: eggs of Chikorita's line hatch it", { skip }, async () => {
	let pack = setJson(fixture("mamoswine"), "pack.json", (m) => {
		m.extends = { species: "CHIKORITA", adds: "first-stage" };
		m.starter.species = "mamoswine";
	});
	pack = setJson(pack, "species/mamoswine.json", (s) => (s.evolutions = [{ method: "EVOLVE_LEVEL", level: 16, into: "CHIKORITA" }]));
	const m = map();
	const done = await inject(rom(), m, game, pack, "2.0");
	const baby = m.slots[0]!.index;
	for (const id of ["CHIKORITA", "BAYLEEF", "MEGANIUM"]) {
		const at = row(m, "firstStages", game.species.get(id)!.value);
		assert.equal(done.rom[at]! | (done.rom[at + 1]! << 8), baby, `${id}'s eggs hatch the new first stage`);
	}
	const at = row(m, "firstStages", game.species.get("CYNDAQUIL")!.value);
	assert.equal(done.rom[at]! | (done.rom[at + 1]! << 8), game.species.get("CYNDAQUIL")!.value, "other lines keep theirs");
});

// The page offers "before" for a species nothing evolves into; the injector rewrites that line's
// breeding rows from the map. The two must name the same lines.
test("the release's breeding lines are the first stages the page offers", () => {
	const released = JSON.parse(readFileSync(join(ROOT, "data/2.0/inject.json"), "utf8")) as InjectionMap;
	const firsts = game.data.species.filter((s) => game.firstStageOf(s.id) === s.id).map((s) => s.id).sort();
	assert.deepEqual(Object.keys(released.firstStageLines).sort(), firsts);
});

// A custom species' EV yield, catch rate, base experience and wild items aren't the pack's: one EV in
// its highest stat (Ralts: Sp. Atk), the Johto starters' catch rate, 64 experience, nothing held
test("the injector sets what the pack no longer gives", { skip }, async () => {
	const m = map();
	const done = await inject(rom(), m, game, fixture("ralts-line"), "2.0");
	const at = row(m, "baseData", m.slots[0]!.index);
	const field = (name: string, n: number) => [...done.rom.slice(at + m.baseData[name]!, at + m.baseData[name]! + n)];
	assert.deepEqual(field("evs", 2), [0, 1 << 6], "1 Sp. Atk EV");
	assert.deepEqual(field("catchRate", 1), [45]);
	assert.deepEqual(field("exp", 1), [64]);
	assert.deepEqual(field("items", 4), [0, 0, 0, 0], "NO_ITEM twice");
});

// The ball the starter was caught in: the pack's (the Ralts line's Love Ball), else a Poké Ball
test("the starter's ball is written as an item index", { skip }, async () => {
	const m = map();
	const ball = async (pack: ReturnType<typeof fixture>) => {
		const done = await inject(rom(), m, game, pack, "2.0");
		const at = m.starter.ball.offset;
		return done.rom[at]! | (done.rom[at + 1]! << 8);
	};
	assert.equal(await ball(fixture("ralts-line")), game.items.get("LOVE_BALL")!.value);
	assert.equal(await ball(setJson(fixture("ralts-line"), "pack.json", (p) => delete p.starter.ball)), game.items.get("POKE_BALL")!.value);
});

// A front with frames but no animation in the pack plays none: the still pic, as the page promises
test("a species without an animation plays none, whatever frames its front has", { skip }, async () => {
	const m = map();
	const done = await inject(rom(), m, game, fixture("eevee-branch"), "2.0"); // a front of 4 frames
	for (const [table, room, script] of [["anims", "anim", STILL_ANIM], ["idles", "idle", STILL_IDLE]] as const) {
		const at = row(m, table, m.slots[0]!.index);
		const address = done.rom[at]! | (done.rom[at + 1]! << 8);
		const r = m.rooms[room]!;
		assert.equal(address, r.address, `${table} points at the slot's own room`);
		const bytes = animScript(script);
		assert.deepEqual([...done.rom.slice(r.offset, r.offset + bytes.length)], [...bytes], `${table}: frame 0 only`);
	}
});

// Kirlia's cry is silent: its slot's own cry, one channel that ends at once
test("a silent cry is written as a cry of no notes", { skip }, async () => {
	const m = map();
	const done = await inject(rom(), m, game, fixture("ralts-line"), "2.0");
	const at = row(m, "cries", m.slots[1]!.index);
	assert.deepEqual([...done.rom.slice(at, at + 6)], [(m.cryNewMon1 + 1) & 0xff, (m.cryNewMon1 + 1) >> 8, 0, 0, 0, 1]);
	const room = m.rooms.cry!;
	const start = room.offset + room.size;
	const address = room.address + room.size + 3;
	assert.deepEqual([...done.rom.slice(start, start + 4)], [5 - 1, address & 0xff, address >> 8, game.data.cryCommands.sound_ret!]);
});
