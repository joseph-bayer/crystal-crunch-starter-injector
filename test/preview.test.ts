import assert from "node:assert/strict";
import { test } from "node:test";
import { previewSheet } from "../src/core/preview.ts";
import { validatePack } from "../src/core/validate.ts";
import { fixture, game } from "./helpers.ts";

test("the preview sheet shows each species, its frames and the pack's problems", () => {
	const files = fixture("ralts-line");
	const html = previewSheet(game, validatePack(files, game));
	for (const name of ["RALTS", "KIRLIA", "GARDEVOIR", "GALLADE"]) assert.match(html, new RegExp(`<h2>${name} `));
	assert.match(html, /frame 1/);
	assert.match(html, /icon 2 \(walking\)/);
	assert.match(html, /No problems: this pack can go into the ROM/);
	assert.match(html, /Mapped from/);
});

test("a pack with no problems says it can go into the ROM", () => {
	const files = fixture("mamoswine");
	assert.match(previewSheet(game, validatePack(files, game)), /No problems: this pack can go into the ROM/);
});
