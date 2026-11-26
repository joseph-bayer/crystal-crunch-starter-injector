// The starter: which Pokémon, its form and shine, nickname, gender, DVs (with its stats at level 5),
// held item, moves and the rival's line, beside its front, back and overworld sprite.

import { Plus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import type { Game } from "../../src/core/game.ts";
import type { Shine, Starter } from "../../src/core/pack.ts";
import type { Problem } from "../../src/core/validate.ts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

import { customLook, gameLook, tryDecode, type Look } from "./art";
import { Field, MovePicker, NumberInput, Pixels, SelectInput, TextInput, Walking, type Option } from "./fields";
import { firstStageOf, moveMarks, movesAt, statsAt, type Dvs } from "./moves";
import { fromBase64, RIVAL_LINES, type PackState } from "./pack-state";
import { paths } from "../../src/core/pack.ts";

const SHINES: { value: Shine; label: string }[] = [
	{ value: "normal", label: "Normal" },
	{ value: "shiny", label: "Shiny" },
	{ value: "alt-shiny", label: "Alternate shiny" },
];
const ONE_GENDER = ["GENDER_F0", "GENDER_F100", "GENDER_UNKNOWN"];
const RANDOM_DVS: Dvs = { attack: 8, defense: 8, speed: 8, special: 8 };

export const formLabel = (species: string, form: string) =>
	form.replace(new RegExp(`^${species}_`), "").replace(/_FORM$/, "").replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

// The species a starter can be, by the pack's kind.
export function starterOptions(game: Game, state: PackState): Option[] {
	const custom = state.species.map((s) => ({ value: s.id, label: s.data.name || s.id }));
	if (state.kind === "new-line") return custom;
	const all = game.data.species.map((s) => ({ value: s.id, label: s.name }));
	if (state.kind === "existing") return all;
	// An extension: its new species and the existing line it adds to
	const base = state.extendsSpecies ? firstStageOf(game, state.extendsSpecies) : "";
	const line = new Set<string>();
	const walk = (id: string) => {
		line.add(id);
		for (const next of game.species.get(id)?.evolvesInto ?? []) walk(next);
	};
	if (base) walk(base);
	return [...custom, ...all.filter((o) => line.has(o.value))];
}

// onAddSpecies: adds a Pokémon of the pack's own (a new line, an extension) while there's a slot.
export function StarterPanel({ game, release, state, update, problems, onAddSpecies }: {
	game: Game;
	release: string;
	state: PackState;
	update: (change: (s: PackState) => void) => void;
	problems: Problem[];
	onAddSpecies?: () => void;
}) {
	const st = state.starter;
	const set = (change: (s: Starter) => void) => update((s) => change(s.starter));
	const custom = state.species.find((s) => s.id === st.species);
	const existing = game.species.get(st.species);
	const field = (name: string) => problems.filter((p) => p.file === "pack.json" && p.field?.startsWith(`starter.${name}`));

	const [look, setLook] = useState<Look>({ colors: [] });
	useEffect(() => {
		let live = true;
		if (custom) {
			const image = (f: string) => tryDecode(state.files[f] ? fromBase64(state.files[f]!) : undefined);
			setLook(customLook(custom.data, { front: image(paths.front(custom.id)), back: image(paths.back(custom.id)), icon: image(paths.icon(custom.id)) }, st.shine !== undefined && st.shine !== "normal"));
		} else if (existing) {
			gameLook(release, existing, st.form, st.shine ?? "normal").then((l) => live && setLook(l));
		} else setLook({ colors: [] });
		return () => {
			live = false;
		};
	}, [game, release, custom, existing, st.form, st.shine, state.files]);

	const base = custom ? Object.values(custom.data.base) : existing?.base ?? [];
	const gender = custom ? custom.data.gender : existing?.gender;
	const genderless = existing?.forms?.find((f) => f.id === st.form)?.genderless;
	const twoGenders = gender && !ONE_GENDER.includes(gender) && !genderless;
	const dvs = st.dvs ?? RANDOM_DVS;
	const stats = base.length === 6 ? statsAt(game.data.limits.starterLevel, base, dvs) : undefined;

	const learnset = custom ? custom.data.learnset : existing?.learnset ?? [];
	const tmhm = custom ? custom.data.tmhm : existing?.tmhm ?? [];
	const eggMoves = custom ? custom.data.egg_moves : game.species.get(firstStageOf(game, st.species))?.eggMoves ?? [];
	const marks = useMemo(() => moveMarks(game, learnset, tmhm, eggMoves), [game, learnset, tmhm, eggMoves]);
	const moveOptions = useMemo(() => game.data.moves.map((m) => ({ value: m.id, label: m.name })), [game]);
	const items = useMemo(() => game.data.items.filter((i) => i.holdable).map((i) => ({ value: i.id, label: i.name })), [game]);
	const balls = useMemo(() => game.data.items.filter((i) => i.ball).map((i) => ({ value: i.id, label: i.name })), [game]);
	// Not the plain form (it's the blank choice), nor the numbers kept unused that look plain
	const forms = existing?.forms?.filter((f) => f.value !== 0) ?? [];
	// The move the chosen form hangs on, which the starter has to keep
	const formMove = forms.find((f) => f.id === st.form)?.move;

	return (
		<Card>
			<CardHeader>
				<CardTitle>The starter</CardTitle>
			</CardHeader>
			<CardContent className="flex flex-col gap-6 lg:flex-row">
				<div className="flex flex-col items-start gap-3">
					<div className="flex items-end gap-4">
						<Pixels image={look.front} scale={3} title="front" />
						<Pixels image={look.back} scale={3} title="back" />
					</div>
					<Walking frames={look.icon} scale={3} />
				</div>
				<div className="flex flex-1 flex-col items-start gap-4">
					<Field label="Pokémon" problems={field("species")} className="w-60">
						<SelectInput value={st.species} options={starterOptions(game, state)} onChange={(v) => set((s) => {
							s.species = v;
							delete s.form;
							if (s.shine === "alt-shiny" && !game.species.get(v)?.altShiny) s.shine = "normal";
						})} empty="Pick one" />
						{onAddSpecies && state.kind !== "existing" && <Button variant="outline" size="sm" className="self-start" onClick={onAddSpecies}><Plus /> Add a Pokémon</Button>}
					</Field>
					{forms.length > 0 && (
						<Field label="Form" problems={field("form")} className="w-60">
							<SelectInput value={st.form ?? ""} options={forms.map((f) => ({ value: f.id, label: formLabel(st.species, f.id) }))} onChange={(v) => set((s) => {
								if (v) s.form = v;
								else delete s.form;
								const move = forms.find((f) => f.id === v)?.move;
								if (move && !s.moves?.includes(move)) s.moves = [move, ...(s.moves ?? movesAt(learnset, game.data.limits.starterLevel)).filter((m) => m !== move)].slice(0, 4);
							})} empty="Plain" />
							{formMove && <span className="text-xs text-muted-foreground">This form knows {game.moves.get(formMove)?.name ?? formMove}; it stays among its moves.</span>}
						</Field>
					)}
					<Field label="Shine" problems={field("shine")}>
						<div className="flex gap-3">
							{SHINES.map((o) => {
								const off = o.value === "alt-shiny" && !existing?.altShiny;
								return (
									<label key={o.value} className={off ? "flex items-center gap-1 opacity-40" : "flex items-center gap-1"}>
										<input type="radio" name="shine" disabled={off} checked={(st.shine ?? "normal") === o.value} onChange={() => set((s) => (s.shine = o.value))} />
										{o.label}
									</label>
								);
							})}
						</div>
					</Field>
					<Field label="Nickname (blank for its species name)" problems={field("nickname")} className="w-60">
						<TextInput value={st.nickname ?? ""} maxLength={game.data.limits.nicknameLength} onChange={(v) => set((s) => (v ? (s.nickname = v) : delete s.nickname))} />
					</Field>
					{twoGenders && (
						<Field label="Gender" problems={field("gender")} className="w-36">
							<SelectInput value={st.gender ?? ""} options={[{ value: "male", label: "Male" }, { value: "female", label: "Female" }]} onChange={(v) => set((s) => (v ? (s.gender = v as "male" | "female") : delete s.gender))} empty="Either" />
						</Field>
					)}
					<Field label="Held item" problems={field("item")} className="w-60">
						<SelectInput value={st.item ?? "BERRY"} options={items} onChange={(v) => set((s) => (s.item = v))} />
					</Field>
					<Field label="Caught in" problems={field("ball")} className="w-60">
						<SelectInput value={st.ball ?? "POKE_BALL"} options={balls} onChange={(v) => set((s) => (v === "POKE_BALL" ? delete s.ball : (s.ball = v)))} />
					</Field>
					<Field label="Rival's line (the rival takes the starter it beats)" problems={problems.filter((p) => p.field === "rival")} className="w-80">
						<SelectInput value={state.rival} options={RIVAL_LINES.map((r) => ({ value: r, label: game.species.get(r)?.name ?? r }))} onChange={(v) => update((s) => (s.rival = v))} />
					</Field>
					<div>
						<Field label="DVs" problems={field("dvs")}>
							<label className="flex items-center gap-2">
								<input type="checkbox" checked={!!st.dvs} onChange={(e) => set((s) => (e.target.checked ? (s.dvs = { ...RANDOM_DVS }) : delete s.dvs))} />
								Choose them (otherwise they're random, as Elm's starters' are{twoGenders ? ", and give the gender chosen" : ""})
							</label>
							{st.dvs && (
								<div className="flex flex-wrap gap-3">
									{(["attack", "defense", "speed", "special"] as const).map((k) => (
										<span key={k} className="flex items-center gap-1 text-xs capitalize">
											{k} <NumberInput value={st.dvs![k]} min={0} max={15} className="w-16" onChange={(v) => set((s) => (s.dvs![k] = v))} />
										</span>
									))}
								</div>
							)}
						</Field>
						{stats && (
							<p className="mt-2 text-xs text-muted-foreground tabular-nums">
								At level {game.data.limits.starterLevel}{st.dvs ? "" : ", with average DVs"}: HP {stats.hp} · Attack {stats.attack} · Defense {stats.defense} · Speed {stats.speed} · Sp. Atk {stats.spAtk} · Sp. Def {stats.spDef}
							</p>
						)}
					</div>
					<div>
						<Field label="Moves" problems={field("moves")}>
							<label className="flex items-center gap-2">
								<input type="checkbox" checked={!!st.moves} disabled={!!formMove} onChange={(e) => set((s) => (e.target.checked ? (s.moves = movesAt(learnset, game.data.limits.starterLevel)) : delete s.moves))} />
								Choose them (otherwise, the moves it learns by level {game.data.limits.starterLevel}: {movesAt(learnset, game.data.limits.starterLevel).map((m) => game.moves.get(m)?.name ?? m).join(", ") || "none"})
							</label>
						</Field>
						{st.moves && (
							<div className="mt-2 flex w-64 flex-col gap-2">
								{[0, 1, 2, 3].map((i) => (
									<MovePicker key={i} value={st.moves![i] ?? ""} moves={moveOptions} marks={marks} locked={!!formMove && st.moves![i] === formMove} onChange={(v) => set((s) => {
										const moves = [...(s.moves ?? [])];
										moves[i] = v;
										s.moves = moves.filter(Boolean);
									})} />
								))}
							</div>
						)}
					</div>
				</div>
			</CardContent>
		</Card>
	);
}
