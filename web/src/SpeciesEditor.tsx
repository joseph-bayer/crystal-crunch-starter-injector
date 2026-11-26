// One custom Pokémon: every field of the species format, its pictures (with the art checker's
// problems drawn on them), animations, cry, moves, evolutions and Pokédex entry.

import { Info, RotateCcw, Trash2, Upload } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";

import { hex, type Rgb } from "../../src/core/art.ts";
import type { Game } from "../../src/core/game.ts";
import { paths, type Evolution, type Species } from "../../src/core/pack.ts";
import { evYield } from "../../src/core/encode.ts";
import { parsePal } from "../../src/core/pal.ts";
import { decodePng, encodePng } from "../../src/core/png.ts";
import type { Problem } from "../../src/core/validate.ts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

import { customLook, defaultArt, to888, tryDecode } from "./art";
import { DropZone, Field, MovePicker, NumberInput, Pixels, Problems, SelectInput, TextInput, UploadLink, Walking, inputClass, type Option } from "./fields";

// The icon color flags, as the page names and explains them (constants/icon_constants.asm)
const ICON_FLAGS: Record<string, { label: string; hint: string }> = {
	ICON_PAL_SWAP: { label: "Swap", hint: "The icon's light gray takes the dark color and its dark gray the light one." },
	ICON_PAL_OFFWHITE: { label: "Off-white", hint: "Whichever color lands on the light gray becomes off-white. If it's eating the color you wanted to keep, add Swap too." },
	ICON_PAL_INK: { label: "Ink", hint: "Off-white light gray and a fixed ink for the dark gray: black, or navy when shiny. Unown uses it, so its shinies read at a glance." },
};
import { moveMarks } from "./moves";
import { fromBase64, toBase64, type PackState } from "./pack-state";

const STATS = [["hp", "HP"], ["attack", "Attack"], ["defense", "Defense"], ["speed", "Speed"], ["sp_attack", "Sp. Atk"], ["sp_defense", "Sp. Def"]] as const;
export const METHODS = ["EVOLVE_LEVEL", "EVOLVE_ITEM", "EVOLVE_ITEM_GENDER", "EVOLVE_TRADE", "EVOLVE_HAPPINESS", "EVOLVE_STAT"];
const pretty = (id: string, prefix = "") => id.replace(new RegExp(`^${prefix}`), "").replace(/_TYPE$/, "").replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
const hex5 = (c: number[]) => "#" + to888(c).map((v) => v.toString(16).padStart(2, "0")).join("");
const from5hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) >> 3) as [number, number, number];

// Gender ratios as people read them (constants/pokemon_data_constants.asm)
const GENDER_LABELS: Record<string, string> = {
	GENDER_F0: "Always male",
	GENDER_F12_5: "87.5% male, 12.5% female",
	GENDER_F25: "75% male, 25% female",
	GENDER_F50: "Half male, half female",
	GENDER_F75: "25% male, 75% female",
	GENDER_F100: "Always female",
	GENDER_UNKNOWN: "Genderless",
};

// Fields that belong together, under one heading
function FieldGroup({ legend, problems = [], children }: { legend: string; problems?: Problem[]; children: ReactNode }) {
	return (
		<fieldset className="flex flex-col gap-2 rounded-md border px-3 pt-1 pb-3">
			<legend className="px-1 text-xs font-medium text-muted-foreground">{legend}</legend>
			{children}
			<Problems problems={problems} />
		</fieldset>
	);
}

function Section({ title, children }: { title: string; children: ReactNode }) {
	return (
		<section className="flex flex-col gap-3 border-t pt-6 first:border-t-0 first:pt-0">
			<h3 className="text-sm font-semibold">{title}</h3>
			{children}
		</section>
	);
}

// One of a species' pictures: upload, the picture with its problems' pixels outlined, and a button
// to merge each pair of colors that look the same on the Game Boy.
// With a fallback, a "Reset to default" button puts the default picture back.
function ArtField({ label, path, state, update, problems, scale = 3, fallback, blank }: { label: string; path: string; state: PackState; update: (c: (s: PackState) => void) => void; problems: Problem[]; scale?: number; fallback?: () => Promise<Uint8Array | undefined>; blank?: [number, number] }) {
	const bytes = state.files[path] ? fromBase64(state.files[path]!) : undefined;
	const image = tryDecode(bytes);
	const mine = problems.filter((p) => p.file === path);
	const pixels = mine.flatMap((p) => p.pixels ?? []);
	// Each pixel of a `from` color made its `to`, all at once (so one change never feeds another)
	const recolor = (pairs: [Rgb, Rgb][]) => {
		if (!bytes) return;
		const img = decodePng(bytes);
		const same = (p: number, c: Rgb) => [0, 1, 2].every((i) => img.rgba[p + i]! >> 3 === c[i]! >> 3);
		for (let p = 0; p < img.rgba.length; p += 4) {
			const pair = pairs.find(([from]) => same(p, from));
			if (pair) img.rgba.set(pair[1], p);
		}
		update((s) => (s.files[path] = toBase64(encodePng(img))));
	};
	const merge = (from: Rgb, to: Rgb) => recolor([[from, to]]);
	const take = async (file: File) => {
		const data = toBase64(new Uint8Array(await file.arrayBuffer()));
		update((s) => (s.files[path] = data));
	};
	// A PNG dragged onto the field takes its place, as an upload does
	const [over, setOver] = useState(false);
	return (
		<div className="flex flex-col gap-2">
			<div className="flex flex-col items-start gap-1">
				<label className="inline-flex cursor-pointer items-center gap-1 text-xs text-primary hover:underline">
					<Upload className="size-3.5" /> {image ? "Replace" : "Upload"} PNG
					<input type="file" accept="image/png" className="hidden" onChange={async (e) => {
						const file = e.target.files?.[0];
						if (file) await take(file);
						e.target.value = "";
					}} />
				</label>
				{fallback && (
					<button type="button" className="inline-flex items-center gap-1 text-xs text-primary hover:underline" onClick={async () => {
						const data = await fallback();
						if (data) update((s) => (s.files[path] = toBase64(data)));
					}}>
						<RotateCcw className="size-3.5" /> Reset to default
					</button>
				)}
				<span className="text-xs font-medium text-muted-foreground">{label}</span>
			</div>
			<div
				className={cn("w-fit rounded-md outline-2 outline-offset-2", over ? "outline outline-primary" : "outline-transparent")}
				title="Drop a PNG here"
				onDragOver={(e) => {
					if (![...e.dataTransfer.items].some((i) => i.kind === "file")) return;
					e.preventDefault();
					e.dataTransfer.dropEffect = "copy";
					setOver(true);
				}}
				onDragLeave={() => setOver(false)}
				onDrop={async (e) => {
					e.preventDefault();
					setOver(false);
					const file = [...e.dataTransfer.files].find((f) => f.type === "image/png" || f.name.toLowerCase().endsWith(".png"));
					if (file) await take(file);
				}}>
				<Pixels image={image} scale={scale} marked={pixels} title="no picture yet: drop a PNG here" blank={blank} />
			</div>
			<Problems problems={mine} />
			<Field label="Artist (optional)">
				<TextInput value={state.credits.find((c) => c.what === path)?.who ?? ""} onChange={(v) => update((s) => {
					s.credits = s.credits.filter((c) => c.what !== path);
					if (v.trim()) s.credits.push({ what: path, who: v });
				})} />
			</Field>
			{mine.flatMap((p) => p.nearDuplicates ?? []).map(([a, b], i) => (
				<Button key={i} variant="outline" size="sm" onClick={() => merge(a, b)}>
					<span className="inline-block size-3 rounded-sm border" style={{ background: `rgb(${a.join(",")})` }} />→
					<span className="inline-block size-3 rounded-sm border" style={{ background: `rgb(${b.join(",")})` }} />
					Make these one color
				</Button>
			))}
			{mine.flatMap((p) => p.nearEdges ?? []).map(([c, to], i) => (
				<Button key={`edge${i}`} variant="outline" size="sm" onClick={() => merge(c, to)}>
					<span className="inline-block size-3 rounded-sm border" style={{ background: `rgb(${c.join(",")})` }} />→
					<span className="inline-block size-3 rounded-sm border" style={{ background: `rgb(${to.join(",")})` }} />
					Make it {to[0] ? "white" : "black"}
				</Button>
			))}
			{mine.filter((p) => p.toGrays?.length).slice(0, 1).map((p) => (
				<Button key="grays" variant="outline" size="sm" title={p.toGrays!.map(([from, to]) => `${hex(from)} → ${hex(to)}`).join(", ")} onClick={() => recolor(p.toGrays!)}>
					{p.toGrays!.map(([from], i) => <span key={i} className="inline-block size-3 rounded-sm border" style={{ background: `rgb(${from.join(",")})` }} />)}→
					<span className="inline-block size-3 rounded-sm border" style={{ background: "rgb(170,170,170)" }} />
					<span className="inline-block size-3 rounded-sm border" style={{ background: "rgb(85,85,85)" }} />
					Make it gray
				</Button>
			))}
		</div>
	);
}

function EvolutionRow({ game, e, intoOptions, onChange, onRemove, problems }: { game: Game; e: Evolution; intoOptions: Option[]; onChange: (e: Evolution) => void; onRemove: () => void; problems: Problem[] }) {
	const items = game.data.items.map((i) => ({ value: i.id, label: i.name }));
	const set = (patch: Partial<Evolution>) => onChange({ ...e, ...patch });
	return (
		<div className="flex flex-wrap items-end gap-2 rounded-md border p-2">
			<Field label="How">
				<SelectInput value={e.method} options={METHODS.map((m) => ({ value: m, label: pretty(m, "EVOLVE_") }))} onChange={(method) => onChange({ method, into: e.into })} />
			</Field>
			{(e.method === "EVOLVE_LEVEL" || e.method === "EVOLVE_STAT") && <Field label="Level"><NumberInput value={e.level} min={1} max={100} onChange={(level) => set({ level })} /></Field>}
			{(e.method === "EVOLVE_ITEM" || e.method === "EVOLVE_ITEM_GENDER" || e.method === "EVOLVE_TRADE") && (
				<Field label={e.method === "EVOLVE_TRADE" ? "Holding (optional)" : "Item"}>
					<SelectInput value={e.item ?? ""} options={items} onChange={(item) => set({ item: item || undefined })} empty={e.method === "EVOLVE_TRADE" ? "Nothing" : "Pick one"} />
				</Field>
			)}
			{e.method === "EVOLVE_ITEM_GENDER" && <Field label="Gender"><SelectInput value={e.gender ?? ""} options={[{ value: "male", label: "Male" }, { value: "female", label: "Female" }]} onChange={(g) => set({ gender: g as "male" | "female" })} empty="Pick one" /></Field>}
			{e.method === "EVOLVE_HAPPINESS" && <Field label="When"><SelectInput value={e.time ?? ""} options={game.data.happinessTriggers.map((t) => ({ value: t.id, label: pretty(t.id, "TR_") }))} onChange={(time) => set({ time })} empty="Pick one" /></Field>}
			{e.method === "EVOLVE_STAT" && <Field label="Attack vs Defense"><SelectInput value={e.stat ?? ""} options={game.data.statTriggers.map((t) => ({ value: t.id, label: pretty(t.id) }))} onChange={(stat) => set({ stat })} empty="Pick one" /></Field>}
			<Field label="Into"><SelectInput value={e.into} options={intoOptions} onChange={(into) => set({ into })} empty="Pick one" /></Field>
			<Button variant="ghost" size="icon" onClick={onRemove} aria-label="Remove"><Trash2 /></Button>
			<Problems problems={problems} />
		</div>
	);
}

export function EvolutionsEditor({ game, list, intoOptions, onChange, problems, fieldPrefix }: { game: Game; list: Evolution[]; intoOptions: Option[]; onChange: (l: Evolution[]) => void; problems: Problem[]; fieldPrefix: string }) {
	return (
		<div className="flex flex-col gap-2">
			{list.map((e, i) => (
				<EvolutionRow key={i} game={game} e={e} intoOptions={intoOptions} problems={problems.filter((p) => p.field?.startsWith(`${fieldPrefix}[${i}]`))}
					onChange={(n) => onChange(list.map((x, j) => (j === i ? n : x)))} onRemove={() => onChange(list.filter((_, j) => j !== i))} />
			))}
			<Button variant="outline" size="sm" className="self-start" onClick={() => onChange([...list, { method: "EVOLVE_LEVEL", level: 20, into: "" }])}>Add an evolution</Button>
		</div>
	);
}

export function SpeciesEditor({ game, release, id, state, update, problems, intoOptions, onRemove }: {
	game: Game;
	release: string;
	id: string;
	state: PackState;
	update: (change: (s: PackState) => void) => void;
	problems: Problem[];
	intoOptions: Option[];
	onRemove: () => void;
}) {
	const entry = state.species.find((s) => s.id === id)!;
	const s = entry.data;
	const file = paths.species(id);
	const mine = problems.filter((p) => p.file === file);
	const field = (name: string) => mine.filter((p) => p.field === name || p.field?.startsWith(name + ".") || p.field?.startsWith(name + "["));
	const set = (change: (d: Species) => void) => update((st) => change(st.species.find((x) => x.id === id)!.data));
	const opts = (list: { id: string }[], prefix = "") => list.map((c) => ({ value: c.id, label: pretty(c.id, prefix) }));
	const types = game.data.types.map((t) => ({ value: t.id, label: t.name }));
	const moveOptions = useMemo(() => game.data.moves.map((m) => ({ value: m.id, label: m.name })), [game]);
	const marks = useMemo(() => moveMarks(game, s.learnset, s.tmhm, s.egg_moves), [game, s.learnset, s.tmhm, s.egg_moves]);
	const custom = "custom" in s.cry;
	// The icon in the mon's own colors, normal and shiny, redrawn as its art and colors change
	const image = (f: string) => tryDecode(state.files[f] ? fromBase64(state.files[f]!) : undefined);
	const frontFile = state.files[paths.front(id)];
	const backFile = state.files[paths.back(id)];
	const iconFile = state.files[paths.icon(id)];
	const icons = useMemo(() => {
		const images = { front: image(paths.front(id)), back: image(paths.back(id)), icon: image(paths.icon(id)) };
		return [["Normal", customLook(s, images, false).icon], ["Shiny", customLook(s, images, true).icon]] as const;
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [frontFile, backFile, iconFile, s.shiny, s.icon_palette_order, id]);
	const cryPath = paths.cry(id);
	const animPaths = [[paths.anim(id), "Animation (optional; none if blank)"], [paths.animIdle(id), "Idle animation (optional; none if blank)"]] as const;
	const text = (path: string) => (state.files[path] ? new TextDecoder().decode(fromBase64(state.files[path]!)) : "");
	const setText = (path: string, value: string) => update((st) => (value ? (st.files[path] = toBase64(new TextEncoder().encode(value))) : delete st.files[path]));
	// A shiny .pal from another project: its two colors become the shiny light and dark
	const [palError, setPalError] = useState<string>();
	const takePal = async (file: File) => {
		const read = parsePal(await file.text());
		if ("error" in read) return setPalError(read.error);
		setPalError(undefined);
		set((d) => (d.shiny = [read.colors[0], read.colors[1]]));
	};

	return (
		<Card>
			<CardHeader className="flex flex-row items-start justify-between gap-4">
				<Field label="Name" problems={field("name")} className="w-64">
					<TextInput className="h-10 text-lg font-semibold" value={s.name} maxLength={game.data.limits.speciesNameLength} onChange={(v) => set((d) => (d.name = v.toUpperCase()))} />
				</Field>
				<Button variant="ghost" size="sm" onClick={onRemove}><Trash2 /> Delete</Button>
			</CardHeader>
			<CardContent className="flex flex-col gap-8">
				<Section title="Pictures">
					<div className="grid grid-cols-2 gap-6 md:grid-cols-4">
						<ArtField label="Front (40, 48 or 56 wide; frames stacked below)" path={paths.front(id)} state={state} update={update} problems={problems} />
						<ArtField label="Back (48x48)" blank={[48, 48]} path={paths.back(id)} state={state} update={update} problems={problems} />
						<ArtField label="Icon (16x32, grays)" blank={[16, 32]} path={paths.icon(id)} state={state} update={update} problems={problems} scale={4} />
						<ArtField label="Footprint (16x16)" blank={[16, 16]} path={paths.footprint(id)} state={state} update={update} problems={problems} scale={4} fallback={() => defaultArt(game, release, "footprint")} />
					</div>
					<div className="grid grid-cols-1 gap-4 md:grid-cols-2">
						{animPaths.map(([path, label]) => (
							<div key={path} className="flex flex-col gap-1">
								{/* Another project's anim.asm or anim_idle.asm, uploaded or dropped, fills the box */}
								<UploadLink accept=".asm,.txt" label="Upload .asm" onFile={async (f) => setText(path, await f.text())} />
								<DropZone accept=".asm,.txt" onFile={async (f) => setText(path, await f.text())}>
									<Field label={label} problems={problems.filter((p) => p.file === path)}>
										<textarea className={inputClass + " h-24 py-1 font-mono text-xs"} value={text(path)} onChange={(e) => setText(path, e.target.value)} placeholder={"; blank: no animation. For example:\n\tframe 1, 08\n\tframe 0, 08\n\tendanim"} />
									</Field>
								</DropZone>
							</div>
						))}
					</div>
				</Section>

				<Section title="Colors">
					<div className="flex flex-wrap items-start gap-8">
						<DropZone accept=".pal" onFile={takePal} className="flex flex-col gap-4">
						{/* Another project's shiny.pal, uploaded or dropped, sets both colors */}
						<div className="flex flex-col gap-1">
							<UploadLink accept=".pal" label="Upload a shiny .pal" onFile={takePal} />
							{palError && <p className="text-xs text-destructive">That palette couldn't be read: {palError}</p>}
						</div>
						{[0, 1].map((i) => (
							<Field key={i} label={i ? "Shiny dark color" : "Shiny light color"} problems={i ? field("shiny") : []}>
								<div className="flex items-center gap-1">
									<input type="color" className="h-8 w-16" value={hex5(s.shiny[i] ?? [0, 0, 0])} onChange={(e) => set((d) => (d.shiny[i] = from5hex(e.target.value)))} />
									{/* The game's own scale: 0-31 a channel, as in a .pal file's RGB lines */}
									{(["R", "G", "B"] as const).map((name, c) => (
										<label key={name} className="flex items-center gap-0.5 text-xs text-muted-foreground">
											{name}
											<NumberInput className="w-14" min={0} max={31} value={(s.shiny[i] ?? [0, 0, 0])[c]}
												onChange={(n) => set((d) => {
													const color = [...(d.shiny[i] ?? [0, 0, 0])] as Rgb;
													color[c] = Math.max(0, Math.min(31, Math.round(n)));
													d.shiny[i] = color;
												})} />
										</label>
									))}
								</div>
							</Field>
						))}
						<div className="flex flex-col gap-1 text-sm">
							<span className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
								Icon colors
								<Tooltip>
									<TooltipTrigger asChild><Info className="size-3.5 cursor-help" aria-label="About icon colors" /></TooltipTrigger>
									<TooltipContent>Icon look funny? Try swapping which colors get applied where, or replacing a color with off-white.</TooltipContent>
								</Tooltip>
							</span>
							<div className="flex gap-3">
								{game.data.iconPaletteOrderFlags.map((f) => (
									<Tooltip key={f.id}>
										<TooltipTrigger asChild>
											<label className="flex items-center gap-1">
												<input type="checkbox" checked={s.icon_palette_order.includes(f.id)} onChange={(e) => set((d) => (d.icon_palette_order = e.target.checked ? [...d.icon_palette_order, f.id] : d.icon_palette_order.filter((x) => x !== f.id)))} />
												{ICON_FLAGS[f.id]?.label ?? pretty(f.id, "ICON_PAL_")}
											</label>
										</TooltipTrigger>
										{ICON_FLAGS[f.id] && <TooltipContent>{ICON_FLAGS[f.id]!.hint}</TooltipContent>}
									</Tooltip>
								))}
							</div>
							<Problems problems={field("icon_palette_order")} />
						</div>
						</DropZone>
						<div className="flex flex-col gap-1 text-sm">
							<span className="text-xs font-medium text-muted-foreground">The icon, as the game colors it</span>
							<div className="flex items-end gap-4">
								{icons.map(([label, frames]) => (
									<div key={label} className="flex flex-col items-center gap-1 text-xs text-muted-foreground">
										<Walking frames={frames} scale={3} />
										{label}
									</div>
								))}
							</div>
							{!frontFile && !backFile && <span className="text-xs text-muted-foreground">Its normal colors come from the front and back.</span>}
						</div>
					</div>
				</Section>

				<Section title="Data">
					<div className="flex flex-wrap items-start gap-6">
						<div className="flex flex-col gap-4">
								<FieldGroup legend="Type" problems={mine.filter((p) => p.field === "types")}>
								<div className="flex flex-wrap gap-3">
									{[0, 1].map((i) => (
										<Field key={i} label={i ? "Second (optional)" : "First"} problems={field(`types[${i}]`)}>
											<SelectInput value={s.types[i] ?? ""} options={types} empty={i ? "None" : undefined} onChange={(v) => set((d) => (d.types = (i ? [d.types[0]!, v] : [v, d.types[1]!]).filter(Boolean)))} />
										</Field>
									))}
								</div>
							</FieldGroup>
							<FieldGroup legend="Misc">
								<div className="flex flex-col gap-3">
									<Field label="Gender ratio" problems={field("gender")}><SelectInput value={s.gender} options={game.data.genderRatios.map((r) => ({ value: r.id, label: GENDER_LABELS[r.id] ?? pretty(r.id, "GENDER_") }))} onChange={(v) => set((d) => (d.gender = v))} /></Field>
									<Field label="Growth" problems={field("growth")}><SelectInput value={s.growth} options={opts(game.data.growthRates, "GROWTH_")} onChange={(v) => set((d) => (d.growth = v))} /></Field>
									<Field label={`Egg cycles (${game.hatchCycles.min} to ${game.hatchCycles.max})`} problems={field("hatch_cycles")}><NumberInput value={s.hatch_cycles} min={game.hatchCycles.min} max={game.hatchCycles.max} onChange={(v) => set((d) => (d.hatch_cycles = v))} /></Field>
								</div>
							</FieldGroup>
						</div>
						<FieldGroup legend="Base stats" problems={field("base")}>
							<div className="flex flex-col gap-1.5">
								{STATS.map(([k, label]) => (
									<label key={k} className="flex items-center justify-between gap-3 text-sm">
										<span className="text-xs text-muted-foreground">{label}</span>
										<NumberInput value={s.base[k]} min={1} max={255} onChange={(v) => set((d) => (d.base[k] = v))} />
									</label>
								))}
								<span className="flex justify-between gap-3 border-t pt-1.5 text-xs text-muted-foreground">Total <span className="tabular-nums">{STATS.reduce((t, [k]) => t + (s.base[k] || 0), 0)}</span></span>
								<span className="text-xs text-muted-foreground">Defeating it gives 1 {STATS.find(([k]) => evYield(s.base)[k])?.[1]} EV.</span>
							</div>
						</FieldGroup>
						<FieldGroup legend="Egg groups" problems={mine.filter((p) => p.field === "egg_groups")}>
							<div className="flex flex-col gap-2">
								{[0, 1].map((i) => (
									<Field key={i} label={i ? "Second (the same again for one)" : "First"} problems={field(`egg_groups[${i}]`)}><SelectInput value={s.egg_groups[i] ?? ""} options={opts(game.data.eggGroups, "EGG_")} onChange={(v) => set((d) => (d.egg_groups[i] = v))} /></Field>
								))}
							</div>
						</FieldGroup>
					</div>
				</Section>

				<Section title="Moves">
					<Field label="By level" problems={field("learnset")}>
						<div className="flex flex-col gap-1">
							{s.learnset.map(([level, move], i) => (
								<div key={i} className="flex items-center gap-2">
									<NumberInput value={level} min={1} max={100} className="w-16" onChange={(v) => set((d) => (d.learnset[i]![0] = v))} />
									<div className="w-64"><MovePicker value={move} moves={moveOptions} marks={marks} onChange={(v) => set((d) => (d.learnset[i]![1] = v))} /></div>
									<Button variant="ghost" size="icon" aria-label="Remove" onClick={() => set((d) => d.learnset.splice(i, 1))}><Trash2 /></Button>
								</div>
							))}
							<Button variant="outline" size="sm" className="self-start" onClick={() => set((d) => d.learnset.push([d.learnset.at(-1)?.[0] ?? 1, "TACKLE"]))}>Add a move</Button>
						</div>
					</Field>
					<Field label="Egg moves" problems={field("egg_moves")}>
						<div className="flex flex-wrap items-center gap-2">
							{s.egg_moves.map((m, i) => (
								<span key={i} className="flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs">
									{game.moves.get(m)?.name ?? m}
									<button type="button" aria-label="Remove" onClick={() => set((d) => d.egg_moves.splice(i, 1))}>×</button>
								</span>
							))}
							<div className="w-56"><MovePicker value="" moves={moveOptions} marks={marks} onChange={(v) => v && set((d) => d.egg_moves.push(v))} /></div>
						</div>
					</Field>
					<Field label="TMs, HMs and tutor moves it can learn" problems={field("tmhm")}>
						<div className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3 lg:grid-cols-5">
							{game.data.teachable.map((t) => (
								<label key={t.move} className="flex items-center gap-1 text-xs">
									<input type="checkbox" checked={s.tmhm.includes(t.move)} onChange={(e) => set((d) => (d.tmhm = e.target.checked ? [...d.tmhm, t.move] : d.tmhm.filter((m) => m !== t.move)))} />
									<span className="text-muted-foreground">{t.kind === "tutor" ? "Tutor" : `${t.kind.toUpperCase()}${String(t.number).padStart(2, "0")}`}</span>
									{game.moves.get(t.move)?.name ?? t.move}
								</label>
							))}
						</div>
					</Field>
				</Section>

				<Section title="Evolutions">
					<EvolutionsEditor game={game} list={s.evolutions} intoOptions={intoOptions.filter((o) => o.value !== id)} problems={mine} fieldPrefix="evolutions" onChange={(l) => set((d) => (d.evolutions = l))} />
				</Section>

				<Section title="Pokédex">
					<div className="grid grid-cols-2 gap-4 md:grid-cols-4">
						<Field label="Category" problems={field("dex.category")}><TextInput value={s.dex.category} onChange={(v) => set((d) => (d.dex.category = v.toUpperCase()))} /></Field>
						<Field label="Height (feet)" problems={field("dex.height")}><NumberInput value={s.dex.height.feet} min={0} onChange={(v) => set((d) => (d.dex.height.feet = v))} /></Field>
						<Field label="Height (inches)"><NumberInput value={s.dex.height.inches} min={0} max={11} onChange={(v) => set((d) => (d.dex.height.inches = v))} /></Field>
						<Field label="Weight (pounds)" problems={field("dex.weight")}><NumberInput value={s.dex.weight} min={0} onChange={(v) => set((d) => (d.dex.weight = v))} /></Field>
					</div>
					<div className="grid grid-cols-1 gap-4 md:grid-cols-2">
						{[0, 1].map((page) => (
							<FieldGroup key={page} legend={`Page ${page + 1} (up to 3 lines of 18)`} problems={field(`dex.text[${page}]`)}>
								{[0, 1, 2].map((line) => (
									<TextInput key={line} className="font-mono" maxLength={18} value={s.dex.text[page]?.[line] ?? ""} onChange={(v) => set((d) => {
										// Both pages' three lines, this one changed, then each page's blank lines at the end dropped
										const pages = [0, 1].map((p) => [0, 1, 2].map((l) => d.dex.text[p]?.[l] ?? ""));
										pages[page]![line] = v;
										for (const p of pages) while (p.length && !p.at(-1)) p.pop();
										d.dex.text = pages[1]!.length ? pages : [pages[0]!];
									})} />
								))}
							</FieldGroup>
						))}
					</div>
				</Section>

				<Section title="Cry">
					<div className="flex gap-4">
						<label className="flex items-center gap-1"><input type="radio" checked={"silent" in s.cry} onChange={() => set((d) => (d.cry = { silent: true }))} /> Silent</label>
						<label className="flex items-center gap-1"><input type="radio" checked={"base" in s.cry} onChange={() => set((d) => (d.cry = { base: "CRY_PIDGEY", pitch: 0, length: 128 }))} /> A cry of the game's, changed</label>
						<label className="flex items-center gap-1"><input type="radio" checked={custom} onChange={() => set((d) => (d.cry = { custom: true }))} /> Custom</label>
					</div>
					{"base" in s.cry ? (
						<div className="flex flex-wrap gap-4">
							<Field label="Cry" problems={field("cry")}><SelectInput value={s.cry.base} options={opts(game.data.cries, "CRY_")} onChange={(v) => set((d) => "base" in d.cry && (d.cry.base = v))} /></Field>
							<Field label="Pitch"><NumberInput value={s.cry.pitch} onChange={(v) => set((d) => "base" in d.cry && (d.cry.pitch = v))} /></Field>
							<Field label="Length"><NumberInput value={s.cry.length} min={0} onChange={(v) => set((d) => "base" in d.cry && (d.cry.length = v))} /></Field>
						</div>
					) : custom ? (
						<Field label="Its notes, in the game's cry format (audio/cries.asm)" problems={problems.filter((p) => p.file === cryPath)}>
							<textarea className={inputClass + " h-48 py-1 font-mono text-xs"} value={text(cryPath)} onChange={(e) => setText(cryPath, e.target.value)} placeholder={"\tchannel_count 1\n\tchannel 5, Cry_Ch5\nCry_Ch5:\n\tsquare_note 8, 15, 2, 1200\n\tsound_ret"} />
						</Field>
					) : (
						<p className="text-xs text-muted-foreground">It makes no sound where the game plays a Pokémon's cry.</p>
					)}
				</Section>
			</CardContent>
		</Card>
	);
}
