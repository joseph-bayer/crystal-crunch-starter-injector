import assert from "node:assert/strict";
import { test } from "node:test";
import { decodePng, encodePng, PngError } from "../src/core/png.ts";
import { indexedPng } from "./helpers.ts";

test("an RGBA picture comes back as it went in", () => {
	const rgba = new Uint8Array(7 * 5 * 4).map((_, i) => (i * 37) & 255);
	const image = decodePng(encodePng({ width: 7, height: 5, rgba }));
	assert.equal(image.width, 7);
	assert.equal(image.height, 5);
	assert.deepEqual(image.rgba, rgba);
});

test("an indexed 2-bit picture, as the game's art is saved, reads by its palette", () => {
	const palette: [number, number, number][] = [[255, 255, 255], [200, 160, 120], [110, 80, 60], [0, 0, 0]];
	const image = decodePng(indexedPng(10, 3, palette, (x, y) => (x + y) % 4));
	for (let y = 0; y < 3; y++) {
		for (let x = 0; x < 10; x++) {
			const p = (y * 10 + x) * 4;
			assert.deepEqual([...image.rgba.subarray(p, p + 4)], [...palette[(x + y) % 4]!, 255], `pixel ${x},${y}`);
		}
	}
});

test("something that isn't a PNG says so", () => {
	assert.throws(() => decodePng(new TextEncoder().encode("GIF89a")), PngError);
});
