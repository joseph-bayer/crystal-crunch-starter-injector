// The page: load a patched Crystal Crunch ROM, choose a starter (one of the game's Pokémon, or your
// own: a new line, or an existing line extended), see every problem beside its field, and download
// the injected ROM once there are none. Nothing is uploaded; the ROM never leaves the browser.

import { Download, Gamepad2, Package, PackageOpen, Plus, RotateCcw, Search, Trash2 } from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useState } from "react";

import { Game, type GameData, type GameSpecies } from "../../src/core/game.ts";
import { checkRom, inject, InjectError, type RomCheck } from "../../src/core/inject.ts";
import type { InjectionMap } from "../../src/core/map.ts";
import { paths, readZip, writeZip, type PackKind } from "../../src/core/pack.ts";
import type { Image } from "../../src/core/png.ts";
import { validatePack } from "../../src/core/validate.ts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

import { defaultArt, gameLook } from "./art";
import { Field, ListIcon, Problems, SelectInput, TextInput, type Option } from "./fields";
import { blankSpecies, fromFiles, initialState, loadState, newSpeciesId, saveState, toBase64, toFiles, type PackState } from "./pack-state";
import { EvolutionsEditor, SpeciesEditor } from "./SpeciesEditor";
import { StarterPanel } from "./StarterPanel";
import { Toasts, useToasts } from "./toasts";

const RELEASE = "2.1.1";
const PATCH_URL = "https://github.com/joseph-bayer/crystal-crunch/releases";

const KINDS: { value: PackKind; label: string; hint: string }[] = [
	{ value: "existing", label: "A Pokémon from the game", hint: "Any of the 251, in any form, normal, shiny or alternate shiny." },
	{ value: "new-line", label: "A new line of your own", hint: `Up to 5 new Pokémon, one of them your starter.` },
	{ value: "extension", label: "Extend a line", hint: "New evolutions or a new first stage for one of the game's lines." },
];

interface Rom {
	name: string;
	bytes: Uint8Array;
	check: RomCheck;
}

function download(name: string, bytes: Uint8Array, type: string) {
	const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }));
	const a = document.createElement("a");
	a.href = url;
	a.download = name;
	a.click();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const fileName = (s: string) => s.trim().replace(/[^\w-]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "starter";

export function App() {
	const [data, setData] = useState<{ game: Game; map: InjectionMap } | string>();
	useEffect(() => {
		Promise.all([fetch(`data/${RELEASE}/game.json`), fetch(`data/${RELEASE}/inject.json`)])
			.then(async ([g, m]) => {
				if (!g.ok || !m.ok) throw new Error("the release's data didn't load");
				setData({ game: new Game((await g.json()) as GameData), map: (await m.json()) as InjectionMap });
			})
			.catch((e: Error) => setData(e.message));
	}, []);
	if (data === undefined) return <p className="p-8 text-muted-foreground">Loading…</p>;
	if (typeof data === "string") return <p className="p-8 text-destructive">{data}</p>;
	return <Injector game={data.game} map={data.map} />;
}

function Injector({ game, map }: { game: Game; map: InjectionMap }) {
	const [state, setState] = useState<PackState>(() => loadState() ?? initialState());
	const [rom, setRom] = useState<Rom>();
	const [view, setView] = useState("starter");
	const [query, setQuery] = useState("");
	const [busy, setBusy] = useState(false);
	const { toasts, show, close } = useToasts();

	const update = (change: (s: PackState) => void) =>
		setState((s) => {
			const next = structuredClone(s);
			change(next);
			return next;
		});
	useEffect(() => {
		saveState(state);
	}, [state]);

	// Each species' sidebar sprite, in its normal colors; one loader per species, so a row loads once
	const iconLook = useMemo(() => {
		const loaders = new Map<string, () => Promise<[Image, Image] | undefined>>();
		return (s: GameSpecies) => {
			let l = loaders.get(s.id);
			if (!l) {
				l = () => gameLook(RELEASE, s, undefined, "normal").then((look) => look.icon);
				loaders.set(s.id, l);
			}
			return l;
		};
	}, [game]);

	const deferred = useDeferredValue(state);
	const checked = useMemo(() => validatePack(toFiles(deferred), game), [deferred, game]);
	const problems = checked.problems;
	const ready = rom?.check.ok && !problems.length;

	const loadRom = async (file: File) => {
		const bytes = new Uint8Array(await file.arrayBuffer());
		setRom({ name: file.name, bytes, check: await checkRom(bytes, map, RELEASE) });
	};

	const run = async () => {
		if (!rom) return;
		setBusy(true);
		try {
			const done = await inject(rom.bytes, map, game, toFiles(state), RELEASE);
			download(`crystal-crunch-${RELEASE}-${fileName(state.name)}.gbc`, done.rom, "application/octet-stream");
			show("Done. Start a new game to meet your starter.");
		} catch (e) {
			show(e instanceof InjectError ? e.message : `Something went wrong: ${(e as Error).message}`, "error");
		} finally {
			setBusy(false);
		}
	};

	const importPack = async (file: File) => {
		try {
			setState(fromFiles(readZip(new Uint8Array(await file.arrayBuffer()))));
			setView("starter");
		} catch (e) {
			show(`That pack couldn't be read: ${(e as Error).message}`, "error");
		}
	};

	const addSpecies = async () => {
		const id = newSpeciesId(state);
		update((s) => {
			s.species.push({ id, data: blankSpecies(id.toUpperCase(), game.commonTeachables) });
			if (s.kind === "new-line" && !s.species.some((x) => x.id === s.starter.species)) s.starter = { species: id, shine: "normal" };
		});
		setView(id);
		// It starts with the default footprint, unless one's been given meanwhile
		const footprint = await defaultArt(game, RELEASE, "footprint");
		if (footprint) update((s) => void (s.species.some((x) => x.id === id) && !s.files[paths.footprint(id)] && (s.files[paths.footprint(id)] = toBase64(footprint))));
	};

	// Deleting one of the pack's own Pokémon, once confirmed: it, its files and its art's credits
	const removeSpecies = (id: string) => {
		const name = state.species.find((x) => x.id === id)?.data.name || id;
		if (!confirm(`Delete ${name}? Its pictures and everything else entered for it go too. This can't be undone.`)) return;
		update((s) => {
			s.species = s.species.filter((x) => x.id !== id);
			for (const path of Object.keys(s.files)) if (path.split("/")[1]?.replace(/\.asm$/, "") === id) delete s.files[path];
			s.credits = s.credits.filter((c) => c.what.split("/")[1] !== id);
			if (s.starter.species === id) s.starter = { species: s.species[0]?.id ?? "", shine: "normal" };
		});
		if (view === id) setView("starter");
	};

	const setKind = (kind: PackKind) =>
		update((s) => {
			s.kind = kind;
			if (kind === "existing" && !game.species.has(s.starter.species)) s.starter = { species: "BULBASAUR", shine: "normal" };
			if (kind === "new-line" && !s.species.some((x) => x.id === s.starter.species)) s.starter = { species: s.species[0]?.id ?? "", shine: "normal" };
		});

	const intoOptions: Option[] = [
		...state.species.map((s) => ({ value: s.id, label: s.data.name || s.id })),
		...(state.kind === "extension" && state.extendsAdds === "first-stage" && state.extendsSpecies ? [{ value: state.extendsSpecies, label: game.species.get(state.extendsSpecies)?.name ?? "" }] : []),
	];
	// Picking the line to extend: a species that isn't a first stage can only gain evolutions, and the
	// species picked becomes the starter (unless the starter is one of the pack's own)
	const extendWith = (s: PackState, id: string) => {
		s.extendsSpecies = id;
		s.extendsEvolutions = [];
		if (!id) return;
		if (game.firstStageOf(id) !== id) s.extendsAdds = "evolutions";
		if (!s.species.some((x) => x.id === s.starter.species)) s.starter = { species: id, shine: "normal" };
	};
	const extendedName = game.species.get(state.extendsSpecies)?.name ?? "";
	const isFirst = !!state.extendsSpecies && game.firstStageOf(state.extendsSpecies) === state.extendsSpecies;
	const shown = game.data.species.filter((s) => !query || s.name.toLowerCase().includes(query.toLowerCase()));
	const manifestProblems = problems.filter((p) => p.file === "pack.json" && !p.field?.startsWith("starter") && p.field !== "rival");
	const editing = state.species.find((s) => s.id === view);

	return (
		<div className="flex min-h-screen flex-col">
			<header className="flex flex-wrap items-center gap-3 border-b px-4 py-3">
				<h1 className="text-lg font-semibold">Crystal Crunch Starter Injector</h1>
				<Badge variant="secondary">for Crystal Crunch {RELEASE}</Badge>
				<div className="ml-auto flex flex-wrap items-center gap-2">
					<label className="inline-flex cursor-pointer">
						<span className="inline-flex h-8 items-center gap-1 rounded-md border px-3 text-sm hover:bg-accent"><Gamepad2 className="size-4" /> {rom ? rom.name : "Load your ROM"}</span>
						<input type="file" accept=".gbc" className="hidden" onChange={(e) => e.target.files?.[0] && loadRom(e.target.files[0])} />
					</label>
					<label className="inline-flex cursor-pointer">
						<span className="inline-flex h-8 items-center gap-1 rounded-md border px-3 text-sm hover:bg-accent"><PackageOpen className="size-4" /> Import a pack</span>
						<input type="file" accept=".zip" className="hidden" onChange={(e) => e.target.files?.[0] && importPack(e.target.files[0])} />
					</label>
					<Button variant="outline" size="sm" onClick={() => (download(`${fileName(state.name)}.zip`, writeZip(toFiles(state)), "application/zip"), show("Saved."))}><Package /> Export the pack</Button>
					<Button variant="ghost" size="sm" onClick={() => confirm("Start over? This clears everything you've entered.") && (setState(initialState()), setView("starter"))}><RotateCcw /> Start over</Button>
					<Button size="sm" disabled={!ready || busy} onClick={run}><Download /> Inject and download</Button>
				</div>
			</header>

			<div className="border-b px-4 py-2 text-sm">
				{!rom && <span className="text-muted-foreground">Load your patched Crystal Crunch {RELEASE} ROM. It stays in your browser; nothing is uploaded.</span>}
				{rom && rom.check.ok && <span className="text-emerald-600 dark:text-emerald-400">Loaded a clean Crystal Crunch {RELEASE} ROM.</span>}
				{rom && !rom.check.ok && <span className="text-destructive">{rom.check.message}. <a className="underline" href={PATCH_URL} target="_blank" rel="noreferrer">Get the patch</a>.</span>}
				{rom?.check.ok && problems.length > 0 && <span className="ml-2 text-muted-foreground">Fix {problems.length === 1 ? "the problem" : `the ${problems.length} problems`} below to download.</span>}
			</div>

			<div className="flex flex-1">
				<aside className="sticky top-0 flex h-screen w-64 shrink-0 flex-col gap-3 overflow-y-auto border-r p-3">
					<div className="flex flex-col gap-1">
						{KINDS.map((k) => (
							<label key={k.value} className={cn("flex cursor-pointer flex-col rounded-md border px-2 py-1.5", state.kind === k.value && "border-primary bg-accent")}>
								<span className="flex items-center gap-2 text-sm font-medium"><input type="radio" checked={state.kind === k.value} onChange={() => setKind(k.value)} />{k.label}</span>
								<span className="text-xs text-muted-foreground">{k.hint}</span>
							</label>
						))}
					</div>
					<button type="button" className={cn("rounded-md px-2 py-1 text-left text-sm hover:bg-accent", view === "starter" && "bg-accent font-medium")} onClick={() => setView("starter")}>
						The starter{problems.some((p) => p.field?.startsWith("starter") || p.field === "rival") ? " ⚠" : ""}
					</button>
					{state.kind !== "existing" && (
						<div className="flex flex-col gap-1">
							<span className="px-2 text-xs font-medium text-muted-foreground">Your Pokémon</span>
							{state.species.map((s) => (
								<div key={s.id} className={cn("group flex items-center rounded-md hover:bg-accent", view === s.id && "bg-accent font-medium")}>
									<button type="button" className="flex-1 px-2 py-1 text-left text-sm" onClick={() => setView(s.id)}>
										{s.data.name || s.id}{problems.some((p) => p.file.includes(`/${s.id}`)) ? " ⚠" : ""}
									</button>
									<button type="button" className="rounded-md p-1 text-muted-foreground hover:text-destructive" aria-label={`Delete ${s.data.name || s.id}`} title="Delete" onClick={() => removeSpecies(s.id)}>
										<Trash2 className="size-3.5" />
									</button>
								</div>
							))}
							{state.species.length < map.slots.length && <Button variant="ghost" size="sm" className="justify-start" onClick={addSpecies}><Plus /> Add a Pokémon</Button>}
						</div>
					)}
					{state.kind !== "new-line" && (
						<div className="flex min-h-0 flex-1 flex-col gap-1">
							<span className="px-2 text-xs font-medium text-muted-foreground">{state.kind === "existing" ? "The game's Pokémon" : "The line to extend"}</span>
							<div className="flex items-center gap-1 rounded-md border px-2">
								<Search className="size-3.5 text-muted-foreground" />
								<input className="h-7 w-full bg-transparent text-sm outline-none" placeholder="Find" value={query} onChange={(e) => setQuery(e.target.value)} />
							</div>
							<div className="min-h-0 flex-1 overflow-y-auto">
								{shown.map((s) => {
									const selected = state.kind === "existing" ? state.starter.species === s.id : state.extendsSpecies === s.id;
									return (
										<button key={s.id} type="button"
											className={cn("flex w-full items-center gap-2 rounded-md px-2 py-0.5 text-left text-sm hover:bg-accent", selected && "bg-accent font-medium")}
											onClick={() => {
												update((st) => {
													if (st.kind === "existing") st.starter = { species: s.id, shine: "normal" };
													else extendWith(st, s.id);
												});
												setView("starter");
											}}>
											<ListIcon look={iconLook(s)} />
											{s.name}
										</button>
									);
								})}
							</div>
						</div>
					)}
				</aside>

				<main className="flex flex-1 flex-col gap-4 p-4">
					<Card>
						<CardHeader><CardTitle>The pack</CardTitle></CardHeader>
						<CardContent className="flex flex-col gap-4">
							<div className="flex flex-col items-start gap-4">
								<Field label="Name" problems={manifestProblems.filter((p) => p.field === "name")} className="w-80"><TextInput value={state.name} onChange={(v) => update((s) => (s.name = v))} /></Field>
								<Field label="By (optional)" className="w-80"><TextInput value={state.author} onChange={(v) => update((s) => (s.author = v))} /></Field>
							</div>
							{state.kind === "extension" && (
								<div className="flex flex-col gap-3">
									<Field label="The line it extends" problems={manifestProblems.filter((p) => p.field === "extends.species")} className="w-60">
										<SelectInput value={state.extendsSpecies} options={game.data.species.map((s) => ({ value: s.id, label: s.name }))} empty="Pick one" onChange={(v) => update((s) => extendWith(s, v))} />
									</Field>
									{state.extendsSpecies && (
										<Field label="Your Pokémon come" problems={manifestProblems.filter((p) => p.field === "extends.adds")}>
											<div className="flex flex-col gap-1 text-sm">
												<label className="flex items-center gap-2">
													<input type="radio" name="adds" checked={state.extendsAdds === "evolutions"} onChange={() => update((s) => (s.extendsAdds = "evolutions"))} />
													After {extendedName}: it evolves into them
												</label>
												<label className={cn("flex items-center gap-2", !isFirst && "opacity-50")}>
													<input type="radio" name="adds" disabled={!isFirst} checked={state.extendsAdds === "first-stage"} onChange={() => update((s) => ((s.extendsAdds = "first-stage"), (s.extendsEvolutions = [])))} />
													Before {extendedName}: a new first stage that evolves into it
												</label>
												{!isFirst && <span className="text-xs text-muted-foreground">A new first stage can only go before {game.species.get(game.firstStageOf(state.extendsSpecies))?.name}, the first stage of {extendedName}'s line.</span>}
											</div>
										</Field>
									)}
									{state.extendsSpecies && state.extendsAdds === "evolutions" && (
										<Field label={`How ${extendedName} evolves into your Pokémon`}>
											<EvolutionsEditor game={game} list={state.extendsEvolutions} intoOptions={intoOptions} problems={manifestProblems} fieldPrefix="extends.evolutions" onChange={(l) => update((s) => (s.extendsEvolutions = l))} />
										</Field>
									)}
									{isFirst && state.extendsAdds === "first-stage" && (
										<p className="text-xs text-muted-foreground">Your Pokémon comes before {extendedName}: give it an evolution into {extendedName}. Eggs of the line will hatch it.</p>
									)}
								</div>
							)}
							<Problems problems={manifestProblems.filter((p) => !["name", "extends.species", "extends.adds"].includes(p.field ?? "") && !p.field?.startsWith("extends.evolutions"))} />
						</CardContent>
					</Card>

					{view === "starter" || !editing ? (
						<StarterPanel game={game} release={RELEASE} state={state} update={update} problems={problems} onAddSpecies={state.species.length < map.slots.length ? addSpecies : undefined} />
					) : (
						<SpeciesEditor key={editing.id} game={game} release={RELEASE} id={editing.id} state={state} update={update} problems={problems} intoOptions={intoOptions}
							onRemove={() => removeSpecies(editing.id)} />
					)}

					{problems.length > 0 && (
						<Card>
							<CardHeader><CardTitle>Every problem ({problems.length})</CardTitle></CardHeader>
							<CardContent>
								<ul className="flex flex-col gap-1 text-sm">
									{problems.map((p, i) => (
										<li key={i}><span className="font-mono text-xs text-muted-foreground">{p.file}{p.field ? ` ${p.field}` : ""}{p.line ? `:${p.line}` : ""}</span> {p.message}</li>
									))}
								</ul>
							</CardContent>
						</Card>
					)}
				</main>
			</div>
			<Toasts toasts={toasts} onClose={close} />
		</div>
	);
}
