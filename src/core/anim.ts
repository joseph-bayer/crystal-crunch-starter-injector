// A front pic's animation script (anim.asm or anim_idle.asm), as gfx/pokemon/*/anim.asm writes them:
//
//   	frame 1, 20     show frame 1 for 20 ticks (frame 0 is the still pic)
//   	setrepeat 2     repeat what follows twice
//   	frame 0, 12
//   	dorepeat 1      jump back to command 1 until the repeats run out
//   	endanim

import { parseAsm, parseNumber, type ScriptProblem } from "./asm.ts";

export function checkAnim(source: string, frames: number): ScriptProblem[] {
	const problems: ScriptProblem[] = [];
	const say = (line: number, message: string) => problems.push({ line, message });
	const commands = parseAsm(source).filter((l) => l.command);
	if (!commands.length) return [{ line: 1, message: "the animation is empty; it needs at least endanim" }];
	const num = (arg: string | undefined, lo: number, hi: number) => {
		const v = parseNumber(arg ?? "");
		return v !== undefined && v >= lo && v <= hi ? v : undefined;
	};
	commands.forEach((l, index) => {
		switch (l.command) {
			case "frame":
				if (l.args.length !== 2) say(l.line, "frame takes a frame number and how many ticks to show it");
				else if (num(l.args[0], 0, frames - 1) === undefined) {
					say(l.line, `frame ${l.args[0]}: the front pic has frames 0 to ${frames - 1}`);
				} else if (num(l.args[1], 1, 255) === undefined) say(l.line, `frame's length is ${l.args[1]}; it must be 1 to 255 ticks`);
				break;
			case "setrepeat":
				if (l.args.length !== 1 || num(l.args[0], 1, 255) === undefined) say(l.line, "setrepeat takes how many times to repeat, 1 to 255");
				break;
			case "dorepeat":
				if (l.args.length !== 1 || num(l.args[0], 0, index) === undefined) {
					say(l.line, `dorepeat takes the number of the command to jump back to, 0 to ${index}`);
				}
				break;
			case "endanim":
				if (l.args.length) say(l.line, "endanim takes nothing");
				break;
			default:
				say(l.line, `${l.command} isn't an animation command (frame, setrepeat, dorepeat, endanim)`);
		}
	});
	const last = commands[commands.length - 1]!;
	if (last.command !== "endanim") say(last.line, "an animation ends with endanim");
	return problems;
}
