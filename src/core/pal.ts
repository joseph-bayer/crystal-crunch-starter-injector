// A palette file from another project, pret-style: `RGB r, g, b` lines, each channel 0-31. A shiny
// palette has the two colors between white and black, light first; a whole one has all four,
// white and black around them.

export type Rgb5 = [number, number, number];

export function parsePal(text: string): { colors: [Rgb5, Rgb5] } | { error: string } {
	const rows: Rgb5[] = [];
	for (const raw of text.split(/\r?\n/)) {
		const line = raw.replace(/;.*/, "").trim();
		if (!line) continue;
		const m = /^RGB\s+(\d+)\s*,\s*(\d+)\s*,\s*(\d+)$/i.exec(line);
		if (!m) return { error: `"${line}" isn't an RGB line (RGB r, g, b)` };
		const color = [m[1], m[2], m[3]].map((v) => parseInt(v!, 10)) as Rgb5;
		if (color.some((v) => v > 31)) return { error: `"${line}": each channel is 0 to 31` };
		rows.push(color);
	}
	if (rows.length === 2) return { colors: [rows[0]!, rows[1]!] };
	if (rows.length === 4) return { colors: [rows[1]!, rows[2]!] };
	return { error: `it has ${rows.length} colors; a shiny palette has 2 (light, then dark), or 4 with white and black around them` };
}
