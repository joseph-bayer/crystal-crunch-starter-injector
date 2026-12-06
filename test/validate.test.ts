import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { paths, readZip, writeZip, type PackFiles } from "../src/core/pack.ts";
import { decodePng } from "../src/core/png.ts";
import { defaultArtPath } from "../src/core/game.ts";
import { validatePack } from "../src/core/validate.ts";
import { BLACK, DARK, fixture, game, gameWith, LIGHT, pic, ROOT, setJson, setText, show, withArt, WHITE, draw, type Rgb } from "./helpers.ts";

const ralts = () => fixture("ralts-line");
const mamoswine = () => fixture("mamoswine");
// A pack with its pictures taken out.
const withoutArt = (files: PackFiles) => new Map([...files].filter(([k]) => !k.startsWith("art/")));
// A release from before the gendered stones the Ralts line needs for Gallade.
const withoutItemGender = gameWith((d) => (d.evolutionMethods = d.evolutionMethods.filter((m) => !m.id.startsWith("EVOLVE_ITEM_"))));

function problemsOf(files: PackFiles, g = game) {
	return validatePack(files, g).problems;
}

// The pack has exactly one problem, on this file (and field), whose message includes this text.
function expectOne(files: PackFiles, file: string, field: string | undefined, text: string | RegExp, g = game) {
	const problems = problemsOf(files, g);
	assert.equal(problems.length, 1, show(problems));
	const p = problems[0]!;
	assert.equal(p.file, file, show(problems));
	if (field !== undefined) assert.equal(p.field, field, show(problems));
	assert.match(p.message, typeof text === "string" ? new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) : text);
	return p;
}

describe("the fixture packs", () => {
	test("the Ralts line has no problems", () => {
		assert.deepEqual(problemsOf(ralts()), []);
	});

	test("in a release without the gendered stones, the Ralts line's only problem is Gallade's evolution method", () => {
		expectOne(ralts(), "species/kirlia.json", "evolutions[1].method", "isn't in this release", withoutItemGender);
	});

	test("the Mamoswine extension has no problems", () => {
		assert.deepEqual(problemsOf(mamoswine(), game), []);
	});

	test("without art, each missing picture is a problem", () => {
		const problems = problemsOf(withoutArt(mamoswine()));
		assert.deepEqual(problems.map((p) => p.file).sort(), ["art/mamoswine/back.png", "art/mamoswine/footprint.png", "art/mamoswine/front.png", "art/mamoswine/icon.png"]);
	});

	test("a pack survives being zipped, even zipped inside a folder", () => {
		const files = ralts();
		assert.deepEqual(problemsOf(readZip(writeZip(files))), []);
		const nested = new Map([...files].map(([k, v]) => [`ralts-line/${k}`, v]));
		assert.deepEqual(problemsOf(readZip(writeZip(nested))), []);
	});
});

describe("species data", () => {
	// The game colors icons from the mon's own two colors; the menu icon palettes were never read
	test("menu icon colors aren't a species field", () => {
		expectOne(setJson(ralts(), "species/ralts.json", (s) => (s.menu_icon_pals = { normal: "PAL_ICON_RED", shiny: "PAL_ICON_RED" })), "species/ralts.json", "menu_icon_pals", "there's no field called menu_icon_pals");
	});

	test("an 11-letter name", () => {
		expectOne(setJson(ralts(), "species/ralts.json", (s) => (s.name = "FLETCHINDER")), "species/ralts.json", "name", "has room for 10");
	});

	test("a name the game already has", () => {
		expectOne(setJson(ralts(), "species/ralts.json", (s) => (s.name = "PIKACHU")), "species/ralts.json", "name", "already one of the game's species");
	});

	test("a character the game can't show", () => {
		expectOne(setJson(ralts(), "species/ralts.json", (s) => (s.name = "RALTS~")), "species/ralts.json", "name", 'uses "~"');
	});

	test("a Fairy type left in", () => {
		expectOne(setJson(ralts(), "species/ralts.json", (s) => (s.types = ["PSYCHIC_TYPE", "FAIRY"])), "species/ralts.json", "types[1]", "no Fairy type");
	});

	test("a move from a later generation", () => {
		expectOne(setJson(ralts(), "species/ralts.json", (s) => s.learnset.push([50, "MOONBLAST"])), "species/ralts.json", "learnset[8][1]", "isn't one of the game's moves");
	});

	test("a TM list naming a move that isn't a TM", () => {
		expectOne(setJson(ralts(), "species/ralts.json", (s) => s.tmhm.push("TELEPORT")), "species/ralts.json", undefined, "isn't a TM, HM or tutor move");
	});

	// The injector sets these; a pack can't
	test("EV yield, catch rate, base experience and wild items aren't species fields", () => {
		for (const [field, value] of [["evs", { hp: 1 }], ["catch_rate", 45], ["base_exp", 64], ["items", ["NO_ITEM", "NO_ITEM"]]] as const) {
			expectOne(setJson(ralts(), "species/ralts.json", (s) => (s[field] = value)), "species/ralts.json", field, `there's no field called ${field}`);
		}
	});

	test("egg cycles outside the game's range", () => {
		const { min, max } = game.hatchCycles;
		assert.deepEqual([min, max], [1, 30]);
		expectOne(setJson(ralts(), "species/ralts.json", (s) => (s.hatch_cycles = max + 1)), "species/ralts.json", "hatch_cycles", `from ${min} to ${max}`);
		expectOne(setJson(ralts(), "species/ralts.json", (s) => (s.hatch_cycles = 0)), "species/ralts.json", "hatch_cycles", `from ${min} to ${max}`);
	});

	test("a new species starts with the TMs every species that learns TMs learns", () => {
		assert.deepEqual(game.commonTeachables, ["CURSE", "TOXIC", "HIDDEN_POWER", "SNORE", "PROTECT", "ENDURE", "FRUSTRATION", "RETURN", "DOUBLE_TEAM", "SWAGGER", "SLEEP_TALK", "REST"]);
		// Attract isn't among them: the genderless can't learn it
		assert.ok(!game.commonTeachables.includes("ATTRACT"));
		assert.deepEqual(validatePack(setJson(ralts(), "species/ralts.json", (s) => (s.tmhm = [...game.commonTeachables])), game).problems, []);
	});

	test("level-up moves out of order", () => {
		expectOne(setJson(ralts(), "species/ralts.json", (s) => s.learnset.push([3, "LEER"])), "species/ralts.json", "learnset[8][0]", "level order");
	});

	test("a misspelt field is named, and so is the field it was meant to be", () => {
		const problems = problemsOf(setJson(ralts(), "species/ralts.json", (s) => ((s.growthrate = "GROWTH_SLOW"), delete s.growth)));
		assert.deepEqual(problems.map((p) => [p.field, p.message.split(" (")[0]]), [["growthrate", "there's no field called growthrate"], ["growth", "growth is missing"]]);
	});

	test("a Pokédex line too long to fit", () => {
		expectOne(setJson(ralts(), "species/ralts.json", (s) => (s.dex.text[0][0] = "The horns on its head")), "species/ralts.json", "dex.text[0][0]", "room for 18");
	});

	test("a shiny color past 31", () => {
		expectOne(setJson(ralts(), "species/ralts.json", (s) => (s.shiny[0] = [32, 0, 0])), "species/ralts.json", "shiny[0]", "0 to 31");
	});
});

describe("the line", () => {
	// A new evolution on the page has nothing picked yet
	test("an evolution with nothing picked to evolve into", () => {
		const problems = problemsOf(setJson(ralts(), "species/ralts.json", (s) => (s.evolutions[0].into = "")));
		const into = problems.filter((p) => p.field === "evolutions[0].into");
		assert.deepEqual(into.map((p) => p.message), ["pick what it evolves into"], show(problems));
	});

	test("an evolution into nothing", () => {
		expectOne(setJson(ralts(), "species/ralts.json", (s) => (s.evolutions[0].into = "kirlai")), "species/ralts.json", "evolutions[0].into", "one of the pack's species");
	});

	test("a species no evolution joins to the line", () => {
		const files = setJson(ralts(), "species/kirlia.json", (s) => s.evolutions.pop());
		const problems = problemsOf(files);
		assert.ok(problems.some((p) => p.file === "species/gallade.json" && /isn't joined/.test(p.message)), show(problems));
	});

	test("a line of 6 species", () => {
		let files = setJson(ralts(), "pack.json", (m) => m.species.push("mega", "giga"));
		for (const id of ["mega", "giga"]) {
			files = setText(files, paths.species(id), new TextDecoder().decode(files.get("species/gallade.json")));
			files = withArt(files, [id]);
		}
		const problems = problemsOf(files);
		assert.ok(problems.some((p) => p.file === "pack.json" && p.field === "species" && /room for 5/.test(p.message)), show(problems));
	});

	test("an extension of a species not in the game", () => {
		expectOne(setJson(mamoswine(), "pack.json", (m) => (m.extends.species = "MEWTHREE")), "pack.json", "extends.species", "isn't one of the game's Pokémon");
	});

	// Any line can be extended
	test("any species can gain evolutions", () => {
		assert.deepEqual(problemsOf(setJson(mamoswine(), "pack.json", (m) => ((m.extends.species = "PIKACHU"), (m.starter.species = "PICHU")))), []);
	});

	test("an extension without its direction", () => {
		expectOne(setJson(mamoswine(), "pack.json", (m) => delete m.extends.adds), "pack.json", "extends.adds", "pick whether your Pokémon come after PILOSWINE or before it");
	});

	test("a new first stage only goes before a line's first stage", () => {
		const problems = problemsOf(setJson(mamoswine(), "pack.json", (m) => {
			m.extends = { species: "PILOSWINE", adds: "first-stage" };
		}));
		assert.ok(problems.some((p) => p.field === "extends.species" && /PILOSWINE isn't its line's first stage.*SWINUB is/.test(p.message)), show(problems));
	});

	// A pack just begun on the page: nothing picked yet reads as a step to take, not a bad value
	test("an extension with no line picked yet", () => {
		const problems = problemsOf(setJson(mamoswine(), "pack.json", (m) => (m.extends.species = "")));
		const ext = problems.filter((p) => p.field === "extends.species");
		assert.deepEqual(ext.map((p) => p.message), ["pick the line it extends"], show(problems));
	});

	test("a pack with no species yet", () => {
		const problems = problemsOf(setJson(ralts(), "pack.json", (m) => (m.species = [])));
		const sp = problems.filter((p) => p.file === "pack.json" && p.field === "species");
		assert.deepEqual(sp.map((p) => p.message), ["the pack has no Pokémon yet: add one"], show(problems));
	});

	test("an extension's starter from outside the line", () => {
		expectOne(setJson(mamoswine(), "pack.json", (m) => (m.starter.species = "BULBASAUR")), "pack.json", "starter.species", "one of the line's species");
	});

	test("an extension's starter may be its new species", () => {
		assert.deepEqual(problemsOf(setJson(mamoswine(), "pack.json", (m) => (m.starter.species = "mamoswine"))), []);
	});

	test("a file nothing uses", () => {
		expectOne(setText(ralts(), "art/ralt/front.png", "x"), "art/ralt/front.png", undefined, "nothing in the pack uses this file");
	});
});

describe("art", () => {
	// Ralts with art drawn here, in the colors these tests name.
	const drawn = () => withArt(ralts(), ["ralts"]);

	test("a front pic with a third color", () => {
		const p = expectOne(
			(() => { const f = drawn(); f.set(paths.front("ralts"), pic(40, 80, [LIGHT, DARK, [216, 160, 120]])); return f; })(),
			"art/ralts/front.png", undefined, "3 colors besides white and black",
		);
		assert.ok(p.pixels?.length, "the problem points at the pixels");
		assert.ok(p.nearDuplicates?.length, "LIGHT and its near twin are offered as one color");
	});

	// An outline in #101010: almost black, but its own color on the Game Boy, so a third one
	test("an almost-black outline is named, and offered as black", () => {
		const outlined = (edge: Rgb) => draw(48, 48, (x, y) => (x === 0 || y === 0 ? edge : x < 16 ? WHITE : [LIGHT, DARK][(x + y) % 2]!));
		const f = drawn();
		f.set(paths.back("ralts"), outlined([16, 16, 16]));
		const p = expectOne(f, "art/ralts/back.png", undefined, "#101010 is almost black, but the game's black is #000000");
		assert.deepEqual(p.nearEdges, [[[16, 16, 16], [0, 0, 0]]]);
		assert.ok(p.pixels?.length && p.pixels.every((px) => px.x === 0 || px.y === 0), "it points at the outline, not the colors");
		// What "Make it black" does: the outline black, and nothing left to fix
		f.set(paths.back("ralts"), outlined(BLACK));
		assert.deepEqual(problemsOf(f), []);
		// Almost white too
		f.set(paths.back("ralts"), draw(48, 48, (x, y) => (x === 0 || y === 0 ? BLACK : x < 16 ? [248, 248, 240] : [LIGHT, DARK][(x + y) % 2]!)));
		const q = expectOne(f, "art/ralts/back.png", undefined, "#f8f8f0 is almost white");
		assert.deepEqual(q.nearEdges, [[[248, 248, 240], [255, 255, 255]]]);
	});

	// An icon drawn in four of its own: white, an outline, and two colors in bands
	const drawnIcon = (outline: Rgb, light: Rgb, dark: Rgb, extra?: Rgb) =>
		draw(16, 32, (x, y) => (x === 0 || y === 0 ? outline : x < 4 ? WHITE : extra && x > 13 ? extra : (x + y) % 2 ? light : dark));
	const LIGHT_GRAY: Rgb = [170, 170, 170];
	const DARK_GRAY: Rgb = [85, 85, 85];

	test("an icon's almost-black outline is offered as black", () => {
		const f = drawn();
		f.set(paths.icon("ralts"), drawnIcon([0, 0, 1], LIGHT_GRAY, DARK_GRAY));
		const p = expectOne(f, "art/ralts/icon.png", undefined, "#000001 is almost black");
		assert.deepEqual(p.nearEdges, [[[0, 0, 1], [0, 0, 0]]]);
		f.set(paths.icon("ralts"), drawnIcon(BLACK, LIGHT_GRAY, DARK_GRAY));
		assert.deepEqual(problemsOf(f), []);
	});

	test("a colored icon is offered in grays: the lighter color light, the darker dark", () => {
		const orange: Rgb = [248, 152, 80];
		const green: Rgb = [56, 184, 24];
		const f = drawn();
		f.set(paths.icon("ralts"), drawnIcon([0, 0, 1], orange, green));
		const p = expectOne(f, "art/ralts/icon.png", undefined, "an icon is drawn in grays");
		assert.deepEqual(p.toGrays, [[[0, 0, 1], BLACK], [orange, LIGHT_GRAY], [green, DARK_GRAY]]);
		// What "Make it gray" does: nothing left to fix
		f.set(paths.icon("ralts"), drawnIcon(BLACK, LIGHT_GRAY, DARK_GRAY));
		assert.deepEqual(problemsOf(f), []);
		// Three colors besides white and black don't fit two grays: no offer
		f.set(paths.icon("ralts"), drawnIcon(BLACK, orange, green, [20, 120, 220]));
		const q = problemsOf(f).find((x) => x.message.includes("drawn in grays"))!;
		assert.equal(q.toGrays, undefined);
	});

	test("front and back with different colors", () => {
		const f = drawn();
		f.set(paths.back("ralts"), pic(48, 48, [LIGHT, [20, 120, 220]]));
		expectOne(f, "art/ralts/back.png", undefined, "front and back share one palette");
	});

	test("a front pic of the wrong width", () => {
		const f = drawn();
		f.set(paths.front("ralts"), pic(64, 64));
		expectOne(f, "art/ralts/front.png", undefined, "40, 48 or 56 pixels wide");
	});

	test("a clear background counts as white", () => {
		const f = drawn();
		f.set(paths.back("ralts"), draw(48, 48, (x, y) => (x < 20 ? "clear" : x === 30 ? BLACK : y % 2 ? LIGHT : DARK)));
		f.set(paths.icon("ralts"), draw(16, 32, (x) => (x < 4 ? "clear" : [85, 85, 85])));
		assert.deepEqual(problemsOf(f), []);
	});

	test("partly see-through pixels", () => {
		const f = drawn();
		f.set(paths.back("ralts"), draw(48, 48, (x, y) => (x < 2 && y < 2 ? "soft" : x === 10 ? BLACK : WHITE)));
		const p = expectOne(f, "art/ralts/back.png", undefined, "4 pixels are partly see-through");
		assert.deepEqual(p.pixels, [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }]);
	});

	test("a colored icon", () => {
		const f = drawn();
		f.set(paths.icon("ralts"), draw(16, 32, () => LIGHT));
		expectOne(f, "art/ralts/icon.png", undefined, "drawn in grays");
	});

	test("a gray footprint", () => {
		const f = drawn();
		f.set(paths.footprint("ralts"), draw(16, 16, () => [128, 128, 128]));
		expectOne(f, "art/ralts/footprint.png", undefined, "black and white only");
	});

	test("an animation that shows a frame the front pic doesn't have", () => {
		const files = setText(ralts(), paths.anim("ralts"), "\tframe 1, 20\n\tframe 2, 10\n\tendanim\n");
		const p = expectOne(files, "anim/ralts/anim.asm", undefined, "frames 0 to 1");
		assert.equal(p.line, 2);
	});

	test("an animation that's fine", () => {
		assert.deepEqual(problemsOf(setText(ralts(), paths.animIdle("ralts"), "\tsetrepeat 2\n\tframe 0, 12\n\tframe 1, 12\n\tdorepeat 1\n\tendanim\n")), []);
	});
});

describe("custom cries", () => {
	const cry = (text: string) => setText(mamoswine(), "cries/mamoswine.asm", text);

	test("a silent cry needs nothing else", () => {
		assert.deepEqual(problemsOf(setJson(ralts(), "species/ralts.json", (s) => (s.cry = { silent: true }))), []);
		expectOne(setJson(ralts(), "species/ralts.json", (s) => (s.cry = { silent: true, pitch: 3 })), "species/ralts.json", "cry.pitch", "there's no field called pitch");
	});

	test("a custom cry whose file is missing", () => {
		const f = new Map(mamoswine());
		f.delete("cries/mamoswine.asm");
		expectOne(f, "cries/mamoswine.asm", undefined, "the custom cry is missing");
	});

	test("a command cries don't use", () => {
		const p = expectOne(cry("\tchannel_count 1\n\tchannel 5, Ch5\nCh5:\n\tnote C_, 4\n\tsound_ret\n"), "cries/mamoswine.asm", undefined, "isn't a command cries use");
		assert.equal(p.line, 4);
	});

	test("a channel that doesn't end", () => {
		expectOne(cry("\tchannel_count 1\n\tchannel 5, Ch5\nCh5:\n\tsquare_note 4, 15, 2, 1200\n"), "cries/mamoswine.asm", undefined, "end with sound_ret");
	});

	test("a note out of range", () => {
		expectOne(cry("\tchannel_count 1\n\tchannel 8, Ch8\nCh8:\n\tnoise_note 4, 16, 2, 92\n\tsound_ret\n"), "cries/mamoswine.asm", undefined, "argument 2 is 16");
	});

	test("a square note on the noise channel", () => {
		expectOne(cry("\tchannel_count 1\n\tchannel 8, Ch8\nCh8:\n\tsquare_note 4, 15, 2, 1200\n\tsound_ret\n"), "cries/mamoswine.asm", undefined, "noise channel");
	});

	test("a channel label that isn't there", () => {
		expectOne(cry("\tchannel_count 1\n\tchannel 5, Ch5\nCh6:\n\tsquare_note 4, 15, 2, 1200\n\tsound_ret\n"), "cries/mamoswine.asm", undefined, "no label Ch5");
	});

	test("local labels and jumps, as the game's own cries use them", () => {
		const text = "Cry:\n\tchannel_count 2\n\tchannel 5, Cry_Ch5\n\tchannel 6, Cry_Ch6\nCry_Ch5:\n\tsquare_note 2, 15, -3, 1200\n.loop\n\tsquare_note 2, 12, 1, 1100\n\tsound_loop 2, .loop\n\tsound_ret\nCry_Ch6:\n\tpitch_offset 2\n\tsound_jump Cry_Ch5.loop\n";
		assert.deepEqual(problemsOf(cry(text)), []);
	});
});

describe("the starter", () => {
	const existing = (starter: Record<string, unknown>) =>
		setText(new Map(), "pack.json", JSON.stringify({ format: 1, kind: "existing", name: "Mine", starter, rival: "CHIKORITA" }));

	test("Bulbasaur, as the page starts, has no problems", () => {
		assert.deepEqual(problemsOf(existing({ species: "BULBASAUR" })), []);
	});

	// The game gives Surf Pikachu its form for knowing Surf, and takes it away when Surf is forgotten
	test("a form that hangs on a move needs the move", () => {
		const problems = problemsOf(existing({ species: "PIKACHU", form: "PIKACHU_SURF_FORM" }));
		assert.deepEqual(problems.map((p) => [p.field, p.message]), [["starter.moves", "the PIKACHU_SURF_FORM knows SURF: choose its moves, with SURF among them"]]);
		assert.equal(problemsOf(existing({ species: "PIKACHU", form: "PIKACHU_FLY_FORM", moves: ["THUNDERSHOCK", "GROWL"] }))[0]?.field, "starter.moves");
		assert.deepEqual(problemsOf(existing({ species: "PIKACHU", form: "PIKACHU_SURF_FORM", moves: ["SURF", "THUNDERSHOCK"] })), []);
	});

	// Forms that change nothing, and every form of a species whose forms aren't offered, aren't the starter's to pick
	test("forms not offered", () => {
		for (const [species, form] of [["GYARADOS", "GYARADOS_XS_FORM"], ["RAICHU", "RAICHU_SURF_FORM"], ["ZUBAT", "ZUBAT_UNUSED_FORM"], ["SHUCKLE", "SHUCKLE_SHUCKIE_HAPPY_FORM"]]) {
			const problems = problemsOf(existing({ species, form }));
			assert.equal(problems[0]?.field, "starter.form", `${form}: ${show(problems)}`);
		}
	});

	test("every choice for an existing Pokémon", () => {
		const files = existing({ species: "SCYTHER", form: "SCYTHER_TEAL_FORM", shine: "alt-shiny", nickname: "Snip", gender: "male", dvs: { attack: 15, defense: 9, speed: 3, special: 8 }, item: "SILVERPOWDER", moves: ["QUICK_ATTACK", "LEER", "SWORDS_DANCE"] });
		assert.deepEqual(problemsOf(files), []);
	});

	test("alt shiny colors a species doesn't have", () => {
		expectOne(existing({ species: "PIKACHU", shine: "alt-shiny" }), "pack.json", "starter.shine", "no alternate shiny colors");
	});

	test("a form that isn't the species'", () => {
		expectOne(existing({ species: "PIKACHU", form: "SCYTHER_TEAL_FORM" }), "pack.json", "starter.form", "one of PIKACHU's forms");
	});

	test("a gender for a Red/Blue form, which has none", () => {
		expectOne(existing({ species: "PIKACHU", form: "PIKACHU_RB_FORM", gender: "female" }), "pack.json", "starter.gender", "this form has no gender");
	});

	test("a gender for an always-male species", () => {
		expectOne(setJson(ralts(), "pack.json", (m) => Object.assign(m.starter, { species: "gallade", gender: "female", dvs: undefined, moves: ["LEER"] })), "pack.json", "starter.gender", "always male");
	});

	test("DVs that give the other gender", () => {
		expectOne(setJson(ralts(), "pack.json", (m) => (m.starter.dvs.attack = 12)), "pack.json", "starter.dvs", "make it male, not female");
	});

	test("a nickname too long, or with a character the naming screen hasn't", () => {
		expectOne(existing({ species: "BULBASAUR", nickname: "Bulbasaurus" }), "pack.json", "starter.nickname", "room for 10");
		expectOne(existing({ species: "BULBASAUR", nickname: "Bulb#1" }), "pack.json", "starter.nickname", 'uses "#", "1"');
	});

	test("five moves", () => {
		expectOne(existing({ species: "BULBASAUR", moves: ["TACKLE", "GROWL", "VINE_WHIP", "LEECH_SEED", "RAZOR_LEAF"] }), "pack.json", "starter.moves", "1 to 4 moves");
	});

	test("a held item that can't be held", () => {
		expectOne(existing({ species: "BULBASAUR", item: "BICYCLE" }), "pack.json", "starter.item", "can't be held");
	});

	test("a ball that isn't a ball", () => {
		expectOne(existing({ species: "BULBASAUR", ball: "POTION" }), "pack.json", "starter.ball", "isn't a ball");
		expectOne(existing({ species: "BULBASAUR", ball: "GOLD_BALL" }), "pack.json", "starter.ball", "one of the game's items");
		assert.deepEqual(problemsOf(existing({ species: "BULBASAUR", ball: "PARK_BALL" })), []);
	});

	test("a custom starter that would know no moves at level 5", () => {
		const files = setJson(ralts(), "pack.json", (m) => {
			m.starter = { species: "gardevoir" };
		});
		const changed = setJson(files, "species/gardevoir.json", (s) => (s.learnset = [[6, "CONFUSION"]]));
		expectOne(changed, "pack.json", "starter.moves", "learns nothing by level 5");
	});

	test("a rival line that isn't one of the three", () => {
		expectOne(existing({ species: "BULBASAUR" }).set("pack.json", new TextEncoder().encode(JSON.stringify({ format: 1, kind: "existing", name: "Mine", starter: { species: "BULBASAUR" }, rival: "BULBASAUR" }))), "pack.json", "rival", "a line the rival can take");
	});

	test("a pack from a newer injector", () => {
		expectOne(setJson(ralts(), "pack.json", (m) => (m.format = 2)), "pack.json", "format", "packs of format 1");
	});
});

describe("the room each slot has in the ROM", () => {
	const room = game.data.limits.room;

	test("more level-up moves than the room holds", () => {
		const files = setJson(ralts(), "species/ralts.json", (s) => {
			s.learnset = Array.from({ length: room.levelUpMoves + 1 }, (_, i) => [i + 1, "GROWL"]);
		});
		expectOne(files, "species/ralts.json", "learnset", `the game has room for ${room.levelUpMoves}`);
	});

	test("more egg moves than the room holds", () => {
		const files = setJson(ralts(), "species/ralts.json", (s) => (s.egg_moves = game.data.moves.slice(0, room.eggMoves + 1).map((m) => m.id)));
		expectOne(files, "species/ralts.json", "egg_moves", `the game has room for ${room.eggMoves}`);
	});

	test("more animation frames than the room holds", () => {
		const f = withArt(ralts(), ["ralts"]);
		f.set(paths.front("ralts"), pic(40, 40 * (room.frontFrames + 1)));
		expectOne(f, "art/ralts/front.png", undefined, `the game has room for ${room.frontFrames}`);
	});

	test("frames whose tiles are all different take more room than a slot has", () => {
		// Every 8x8 tile its own: each tile's number written in its pixels, 25 tiles a frame
		const f = withArt(ralts(), ["ralts"]);
		const frames = room.frontFrames;
		f.set(paths.front("ralts"), draw(40, 40 * frames, (x, y) => {
			const tile = (y >> 3) * 5 + (x >> 3);
			return (tile >> (((y & 7) * 8 + (x & 7)) % 9)) & 1 ? DARK : LIGHT;
		}));
		expectOne(f, "art/ralts/front.png", undefined, `the game has room for ${room.frontTiles}`);
	});

	test("a custom cry longer than its room", () => {
		const notes = "\tsquare_note 2, 15, 2, 1200\n".repeat(Math.ceil(room.cryRoom / 4));
		const files = setText(mamoswine(), "cries/mamoswine.asm", `\tchannel_count 1\n\tchannel 5, Ch5\nCh5:\n${notes}\tsound_ret\n`);
		expectOne(files, "cries/mamoswine.asm", undefined, `the game has room for ${room.cryRoom}`);
	});

	test("an animation longer than its room", () => {
		const frames = "\tframe 1, 4\n\tframe 0, 4\n".repeat(room.animRoom / 4);
		expectOne(setText(ralts(), paths.anim("ralts"), frames + "\tendanim\n"), "anim/ralts/anim.asm", undefined, `the game has room for ${room.animRoom}`);
	});
});

describe("the page's defaults", () => {
	test("the default footprint is blank, and a footprint the game takes", () => {
		const footprint = readFileSync(join(ROOT, "data", defaultArtPath(game.data, "2.0", "footprint")));
		const image = decodePng(new Uint8Array(footprint));
		assert.deepEqual([image.width, image.height], [16, 16]);
		assert.ok(image.rgba.every((v) => v === 255), "all white");
		const files = new Map(ralts());
		files.set(paths.footprint("ralts"), new Uint8Array(footprint));
		assert.deepEqual(problemsOf(files), []);
	});
});
