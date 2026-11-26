// A custom cry, pasted in the game's cry note format: the same commands audio/cries.asm uses.
//
//   Cry_Mamoswine:
//   	channel_count 3
//   	channel 5, Cry_Mamoswine_Ch5
//   	channel 6, Cry_Mamoswine_Ch6
//   	channel 8, Cry_Mamoswine_Ch8
//   Cry_Mamoswine_Ch5:
//   	duty_cycle_pattern 0, 2, 0, 2
//   	square_note 2, 8, 8, 1752
//   	sound_ret
//   ...

import { parseAsm, parseNumber, resolveLabel, type AsmLine, type ScriptProblem } from "./asm.ts";

type Range = [number, number];

interface CommandRule {
	args: (Range | "label")[];
	bytes: number;
	// Ranges a single argument may also take (the fade's and sweep's negative half).
	alt?: Record<number, Range>;
}

const FADE: Range = [0, 15];
const COMMANDS: Record<string, CommandRule> = {
	square_note: { args: [[0, 255], [0, 15], FADE, [0, 2047]], bytes: 4, alt: { 2: [-7, -1] } },
	noise_note: { args: [[0, 255], [0, 15], FADE, [0, 255]], bytes: 3, alt: { 2: [-7, -1] } },
	duty_cycle_pattern: { args: [[0, 3], [0, 3], [0, 3], [0, 3]], bytes: 2 },
	duty_cycle: { args: [[0, 3]], bytes: 2 },
	pitch_sweep: { args: [[0, 15], [0, 15]], bytes: 2, alt: { 1: [-7, -1] } },
	pitch_offset: { args: [[0, 65535]], bytes: 3 },
	sound_loop: { args: [[0, 255], "label"], bytes: 4 },
	sound_call: { args: ["label"], bytes: 3 },
	sound_jump: { args: ["label"], bytes: 3 },
	sound_ret: { args: [], bytes: 1 },
};

// Cries play on the two square channels and the noise channel.
const CRY_CHANNELS = [5, 6, 8];

export interface CryCheck {
	problems: ScriptProblem[];
	bytes: number;
}

export function checkCry(source: string): CryCheck {
	const problems: ScriptProblem[] = [];
	const lines = parseAsm(source);
	const say = (line: number, message: string) => problems.push({ line, message });
	if (!lines.length) {
		say(1, "the cry is empty");
		return { problems, bytes: 0 };
	}

	const defined = new Set(lines.flatMap((l) => l.labels));
	const body = lines.filter((l) => l.command);
	const head = body[0]!;
	let bytes = 0;

	// The header: channel_count, then one channel line per channel.
	if (head.command !== "channel_count") {
		say(head.line, "a cry starts with channel_count (how many channels it plays on), then a channel line for each");
		return { problems, bytes };
	}
	const count = parseNumber(head.args[0] ?? "");
	if (head.args.length !== 1 || count === undefined || count < 1 || count > CRY_CHANNELS.length) {
		say(head.line, `channel_count takes one number, 1 to ${CRY_CHANNELS.length}`);
		return { problems, bytes };
	}
	const channels = body.slice(1, 1 + count);
	const starts = new Map<string, number>();
	const used = new Set<number>();
	channels.forEach((c, i) => {
		if (c.command !== "channel") {
			say(c.line, `channel_count says ${count} channels, but line ${c.line} isn't channel ${i + 1}'s channel line`);
			return;
		}
		const id = parseNumber(c.args[0] ?? "");
		if (c.args.length !== 2 || id === undefined || !CRY_CHANNELS.includes(id)) {
			say(c.line, `channel takes a channel number (${CRY_CHANNELS.join(", ")}) and the label its notes start at`);
			return;
		}
		if (used.has(id)) say(c.line, `channel ${id} is listed twice`);
		used.add(id);
		const label = resolveLabel(c.args[1]!, c.scope);
		if (!defined.has(label)) say(c.line, `no label ${c.args[1]} for channel ${id}'s notes`);
		starts.set(label, id);
		bytes += 3;
	});
	// Everything after the header, label-only lines included: they start channels.
	const headerEnd = channels.length ? channels[channels.length - 1]!.line : head.line;
	const notes = lines.filter((l) => l.line > headerEnd);

	let channel: number | undefined;
	let last: AsmLine | undefined;
	const ends = (l: AsmLine | undefined) =>
		l && (l.command === "sound_ret" || l.command === "sound_jump" || (l.command === "sound_loop" && parseNumber(l.args[0] ?? "") === 0));
	for (const l of notes) {
		const start = l.labels.find((n) => starts.has(n));
		if (start !== undefined) {
			if (last && !ends(last)) say(last.line, "a channel's notes end with sound_ret");
			channel = starts.get(start);
		}
		if (!l.command) continue;
		last = l;
		const rule = COMMANDS[l.command];
		if (!rule) {
			say(l.line, `${l.command} isn't a command cries use (they use ${Object.keys(COMMANDS).join(", ")})`);
			continue;
		}
		bytes += rule.bytes;
		if (l.args.length !== rule.args.length) {
			say(l.line, `${l.command} takes ${rule.args.length} argument${rule.args.length === 1 ? "" : "s"}, not ${l.args.length}`);
			continue;
		}
		rule.args.forEach((range, i) => {
			const arg = l.args[i]!;
			if (range === "label") {
				if (!defined.has(resolveLabel(arg, l.scope))) say(l.line, `no label ${arg}`);
				return;
			}
			const v = parseNumber(arg);
			const alt = rule.alt?.[i];
			const fits = (r: Range) => v !== undefined && v >= r[0] && v <= r[1];
			if (!fits(range) && !(alt && fits(alt))) {
				const allowed = alt ? `${alt[0]} to ${range[1]}` : `${range[0]} to ${range[1]}`;
				say(l.line, `${l.command}'s argument ${i + 1} is ${arg}; it must be ${allowed}`);
			}
		});
		if (channel === 8 && l.command === "square_note") say(l.line, "channel 8 is the noise channel: use noise_note");
		if (channel !== undefined && channel !== 8 && l.command === "noise_note") say(l.line, `channel ${channel} is a square channel: use square_note`);
	}
	if (last && !ends(last)) say(last.line, "a channel's notes end with sound_ret");
	if (!notes.some((l) => l.command)) say(head.line, "the cry has no notes");
	return { problems, bytes };
}
