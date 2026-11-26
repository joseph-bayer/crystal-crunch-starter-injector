// The preview sheet: one HTML page showing a pack the way the game will, with its problems on top.
// Each species' front frames, back, icon and footprint, in its normal and shiny colors, and its data
// with the original values it was mapped from.

import { luminance, middleColors, sameColor as same, type Rgb } from "./art.ts";
import type { Game } from "./game.ts";
import { paths, type Species } from "./pack.ts";
import { encodePng, type Image } from "./png.ts";
import type { Checked } from "./validate.ts";

const SCALE = 3;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const to888 = (c: number[]): Rgb => [0, 1, 2].map((i) => (c[i]! << 3) | (c[i]! >> 2)) as Rgb;

function dataUrl(image: Image): string {
	const png = encodePng(image);
	let s = "";
	for (const b of png) s += String.fromCharCode(b);
	return "data:image/png;base64," + btoa(s);
}

export function crop(image: Image, y: number, h: number): Image {
	return { width: image.width, height: h, rgba: image.rgba.slice(y * image.width * 4, (y + h) * image.width * 4) };
}

export function recolor(image: Image, map: (c: Rgb) => Rgb | undefined): Image {
	const rgba = image.rgba.slice();
	for (let p = 0; p < rgba.length; p += 4) {
		const to = map([rgba[p]!, rgba[p + 1]!, rgba[p + 2]!]);
		if (to === undefined) rgba[p + 3] = 0;
		else [rgba[p], rgba[p + 1], rgba[p + 2]] = to;
	}
	return { ...image, rgba };
}

// The pic's own two colors, light then dark.
export function picColors(front: Image | undefined, back: Image | undefined): Rgb[] {
	const all = [...(front ? middleColors(front) : []), ...(back ? middleColors(back) : [])];
	const unique = all.filter((c, i) => all.findIndex((d) => same(c, d)) === i);
	return unique.sort((a, b) => luminance(b) - luminance(a));
}

// How the game paints an icon: white is see-through, the two grays take the mon's two colors as
// its icon palette order arranges them, black stays black.
export function iconPalette(colors: Rgb[], order: string[], shiny: boolean): [Rgb, Rgb] {
	let light = colors[0] ?? [255, 255, 255];
	let dark = colors[1] ?? colors[0] ?? [0, 0, 0];
	if (order.includes("ICON_PAL_SWAP")) [light, dark] = [dark, light];
	if (order.includes("ICON_PAL_OFFWHITE") || order.includes("ICON_PAL_INK")) light = [255, 255, 255];
	if (order.includes("ICON_PAL_INK")) dark = shiny ? to888([0, 4, 18]) : [0, 0, 0];
	return [light, dark];
}

export function paintIcon(icon: Image, palette: [Rgb, Rgb]): Image {
	return recolor(icon, (c) => {
		const v = c[0];
		if (v >= 224) return undefined;
		if (v >= 128) return palette[0];
		if (v >= 32) return palette[1];
		return [0, 0, 0];
	});
}

function img(image: Image | undefined, label: string): string {
	if (!image) return `<figure class="missing"><div>missing</div><figcaption>${esc(label)}</figcaption></figure>`;
	return `<figure><img src="${dataUrl(image)}" width="${image.width * SCALE}" height="${image.height * SCALE}" alt="${esc(label)}"><figcaption>${esc(label)}</figcaption></figure>`;
}

function row(label: string, value: string): string {
	return `<tr><th>${esc(label)}</th><td>${value}</td></tr>`;
}

function swatch(c: Rgb): string {
	return `<span class="swatch" style="background:rgb(${c.join(",")})"></span>`;
}

function speciesSection(game: Game, id: string, s: Species, checked: Checked): string {
	const get = (f: string) => checked.images.get(f);
	const front = get(paths.front(id));
	const back = get(paths.back(id));
	const icon = get(paths.icon(id));
	const footprint = get(paths.footprint(id));
	const colors = picColors(front, back);
	const shinyColors = Array.isArray(s.shiny) ? s.shiny.map((c) => to888(c)) : [];
	const toShiny = (c: Rgb) => {
		const i = colors.findIndex((d) => same(c, d));
		return i >= 0 && shinyColors[i] ? shinyColors[i] : c;
	};

	const pics = (shiny: boolean) => {
		const out: string[] = [];
		const paint = (image: Image) => (shiny ? recolor(image, toShiny) : image);
		if (front && front.height % front.width === 0) {
			for (let f = 0; f < front.height / front.width; f++) out.push(img(paint(crop(front, f * front.width, front.width)), f ? `frame ${f}` : "front"));
		} else out.push(img(front && paint(front), "front"));
		out.push(img(back && paint(back), "back"));
		const order = Array.isArray(s.icon_palette_order) ? s.icon_palette_order : [];
		const pal = iconPalette(shiny ? shinyColors : colors, order, shiny);
		if (icon && icon.height === 32) {
			out.push(img(paintIcon(crop(icon, 0, 16), pal), "icon 1"), img(paintIcon(crop(icon, 16, 16), pal), "icon 2 (walking)"));
		} else out.push(img(icon && paintIcon(icon, pal), "icon"));
		return out.join("");
	};

	const name = (list: { id: string; name: string }[], v: string) => list.find((x) => x.id === v)?.name ?? v;
	const stats = (o: Record<string, number> | undefined) => (o ? Object.entries(o).map(([k, v]) => `${k.replace("_", " ")} ${v}`).join(", ") : "");
	const evo = Array.isArray(s.evolutions) ? s.evolutions.map((e) => esc(`${e.method.replace("EVOLVE_", "").toLowerCase()} ${[e.level, e.item, e.time, e.stat, e.gender].filter((x) => x !== undefined).join(" ")} → ${e.into}`)).join("<br>") : "";
	const cry = s.cry && "custom" in s.cry ? `custom (${esc(paths.cry(id))})` : s.cry && "silent" in s.cry ? "silent" : s.cry ? esc(`${s.cry.base}, pitch ${s.cry.pitch}, length ${s.cry.length}`) : "";
	const dex = s.dex ? esc(`${s.dex.category}, ${s.dex.height?.feet}'${String(s.dex.height?.inches).padStart(2, "0")}", ${s.dex.weight} lb`) + "<br>" + (s.dex.text ?? []).map((p) => (Array.isArray(p) ? p.map(esc).join("<br>") : "")).join("<hr>") : "";

	return `<section>
<h2>${esc(String(s.name))} <small>${esc(id)}</small></h2>
<div class="art"><h3>Normal</h3>${pics(false)}${img(footprint, "footprint")}</div>
<div class="art"><h3>Shiny</h3>${pics(true)}</div>
<p class="colors">Colors: ${colors.map(swatch).join("") || "none"} shiny ${shinyColors.map(swatch).join("")}</p>
<table>
${row("Types", esc((s.types ?? []).map((t) => name(game.data.types, t)).join(" / ")))}
${row("Base stats", esc(stats(s.base as unknown as Record<string, number>)))}
${row("Gender, growth, hatch", esc(`${s.gender}, ${s.growth}, ${s.hatch_cycles} cycles`))}
${row("Egg groups", esc((s.egg_groups ?? []).join(", ")))}
${row("Level-up moves", esc((s.learnset ?? []).map((r) => `${r[0]} ${name(game.data.moves, r[1])}`).join(", ")))}
${row("TM/HM/tutor", esc((s.tmhm ?? []).map((m) => name(game.data.moves, m)).join(", ")))}
${row("Egg moves", esc((s.egg_moves ?? []).map((m) => name(game.data.moves, m)).join(", ")))}
${row("Evolutions", evo)}
${row("Pokédex", dex)}
${row("Cry", cry)}
${row("Icon", esc(`${(s.icon_palette_order ?? []).join(" | ") || "normal order"}`))}
${s.source ? row("Mapped from", `<pre>${esc(JSON.stringify(s.source, null, 2))}</pre>`) : ""}
</table>
</section>`;
}

export function previewSheet(game: Game, checked: Checked): string {
	const m = checked.manifest;
	const problems = checked.problems.length
		? `<ol class="problems">${checked.problems.map((p) => `<li><code>${esc(p.file)}${p.field ? " " + esc(p.field) : ""}${p.line ? `:${p.line}` : ""}</code> ${esc(p.message)}${p.pixels?.length ? ` <span class="px">at ${p.pixels.slice(0, 6).map((x) => `(${x.x}, ${x.y})`).join(" ")}${p.pixels.length > 6 ? " …" : ""}</span>` : ""}</li>`).join("")}</ol>`
		: `<p class="ok">No problems: this pack can go into the ROM.</p>`;
	const st = m?.starter;
	const starter = st
		? esc([`${st.species}${st.form ? ` (${st.form})` : ""}`, st.shine ?? "normal", st.nickname ? `"${st.nickname}"` : "", st.gender ?? "", st.item ?? "BERRY", `in a ${st.ball ?? "POKE_BALL"}`, st.moves ? st.moves.join(", ") : "level-up moves", st.dvs ? `DVs ${Object.values(st.dvs).join("/")}` : ""].filter(Boolean).join(" · "))
		: "";
	const sections = [...checked.species].map(([id, s]) => speciesSection(game, id, s, checked)).join("\n");
	return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(m?.name ?? "Pack")} preview</title>
<style>
:root{color-scheme:light dark;--bg:#fff;--fg:#1b1b1f;--muted:#666;--line:#ddd;--bad:#b3261e;--good:#1b6e3a;--chip:#f3f3f5}
@media (prefers-color-scheme:dark){:root{--bg:#141416;--fg:#e6e6ea;--muted:#9a9aa2;--line:#33333a;--bad:#ff8a80;--good:#7bd88f;--chip:#222228}}
body{margin:0;padding:24px 16px;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,sans-serif}
main{max-width:960px;margin:0 auto}
h1{margin:0 0 4px}h2{margin:32px 0 8px;border-top:1px solid var(--line);padding-top:16px}h2 small{color:var(--muted);font-weight:400}
h3{margin:0;width:100%;font-size:13px;color:var(--muted);font-weight:600}
.meta{color:var(--muted)}
.problems li{color:var(--bad);margin:4px 0}.problems code{color:var(--fg);background:var(--chip);padding:0 4px;border-radius:4px}
.px{color:var(--muted);font-size:13px}
.ok{color:var(--good);font-weight:600}
.art{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;margin:12px 0}
figure{margin:0;text-align:center}figure img{image-rendering:pixelated;background:#fff;display:block;border:1px solid var(--line)}
figcaption{font-size:12px;color:var(--muted)}
.missing div{width:96px;height:96px;display:grid;place-items:center;border:1px dashed var(--muted);color:var(--muted);font-size:13px}
.swatch{display:inline-block;width:16px;height:16px;border:1px solid var(--line);vertical-align:middle;margin-right:4px;border-radius:3px}
table{border-collapse:collapse;width:100%}th,td{text-align:left;vertical-align:top;padding:6px 8px;border-bottom:1px solid var(--line)}th{width:170px;color:var(--muted);font-weight:500}
pre{margin:0;white-space:pre-wrap;font-size:13px}hr{border:0;border-top:1px dashed var(--line)}
</style></head><body><main>
<h1>${esc(m?.name ?? "Pack")}</h1>
<p class="meta">${esc(m?.kind ?? "")} pack for Crystal Crunch ${esc(game.data.release)}${m?.author ? ` · by ${esc(m.author)}` : ""}${m?.extends ? ` · extends ${esc(m.extends.species)}` : ""} · rival takes ${esc(m?.rival ?? "?")}</p>
<p><strong>Starter:</strong> ${starter}</p>
<h2>Problems</h2>
${problems}
${sections}
</main></body></html>
`;
}
