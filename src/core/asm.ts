// Reads the small pieces of the game's assembly a pack may hold: a cry's notes and a front pic's
// animation scripts. One command a line; `;` starts a comment; `Label:` and `.local:` name places.

export interface AsmLine {
	line: number; // 1-based
	labels: string[]; // labels defined on this line, local ones in full (Global.local)
	command?: string;
	args: string[];
	scope: string; // the global label in force, for resolving `.local` references
}

export interface ScriptProblem {
	line: number;
	message: string;
}

// `Label:`, `Label::`, `.local:`, or a bare `.local` at the start of a line.
const LABEL = /^\s*(\.?[A-Za-z_][\w.]*)::?|^(\.[A-Za-z_]\w*)(?=\s|$)/;

export function parseAsm(source: string): AsmLine[] {
	const lines: AsmLine[] = [];
	let scope = "";
	source.split(/\r?\n/).forEach((raw, i) => {
		let rest = raw.replace(/;.*$/, "");
		const labels: string[] = [];
		for (let m = LABEL.exec(rest); m; m = LABEL.exec(rest)) {
			const name = (m[1] ?? m[2])!;
			if (name.startsWith(".")) labels.push(scope + name);
			else {
				scope = name.split(".")[0]!;
				labels.push(name);
			}
			rest = rest.slice(m[0].length);
		}
		rest = rest.trim();
		if (!rest && !labels.length) return;
		const m = /^([A-Za-z_]\w*)\s*(.*)$/.exec(rest);
		const command = m ? m[1] : rest || undefined;
		const args = m && m[2]!.trim() ? m[2]!.split(",").map((a) => a.trim()) : [];
		lines.push({ line: i + 1, labels, command, args, scope });
	});
	return lines;
}

// A number as the assembler writes one: 12, -3, $1f, %0101.
export function parseNumber(arg: string): number | undefined {
	const m = /^(-?)(\$[0-9a-fA-F]+|%[01]+|\d+)$/.exec(arg);
	if (!m) return undefined;
	const body = m[2]!;
	const v = body[0] === "$" ? parseInt(body.slice(1), 16) : body[0] === "%" ? parseInt(body.slice(1), 2) : parseInt(body, 10);
	return m[1] ? -v : v;
}

export function resolveLabel(ref: string, scope: string): string {
	return ref.startsWith(".") ? scope + ref : ref;
}
