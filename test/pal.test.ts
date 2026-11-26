// Reading a shiny palette file from another project, for the page's "Upload a shiny .pal".

import assert from "node:assert/strict";
import { test } from "node:test";
import { parsePal } from "../src/core/pal.ts";

test("a pret shiny.pal: two RGB lines, light then dark, tabbed and with blank lines", () => {
	assert.deepEqual(parsePal("\n\tRGB 08, 21, 24\t\n\tRGB 26, 12, 05\n\n\n"), { colors: [[8, 21, 24], [26, 12, 5]] });
	assert.deepEqual(parsePal("RGB 31,31,16 ; light\r\nRGB 16,16,8\r\n"), { colors: [[31, 31, 16], [16, 16, 8]] });
});

test("a whole palette of four: the two between white and black", () => {
	assert.deepEqual(parsePal("RGB 31, 31, 31\nRGB 20, 10, 5\nRGB 10, 5, 2\nRGB 00, 00, 00\n"), { colors: [[20, 10, 5], [10, 5, 2]] });
});

test("what isn't a shiny palette says why", () => {
	assert.match((parsePal("RGB 1, 2, 3\n") as { error: string }).error, /1 colors; a shiny palette has 2/);
	assert.match((parsePal("RGB 40, 2, 3\nRGB 1, 2, 3\n") as { error: string }).error, /0 to 31/);
	assert.match((parsePal("\tframe 1, 06\n") as { error: string }).error, /isn't an RGB line/);
});
