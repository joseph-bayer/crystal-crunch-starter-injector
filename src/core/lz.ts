// The game's LZ format, written with literals only: no compressor to port, and a size known in
// advance, so each slot's room holds the largest pic it can take.
//
// A command byte holds the command in its top 3 bits and the length - 1 in the other 5. The long
// form (top bits 111) holds the command in the next 3 bits and a 9-bit length - 1: the byte's low
// bit, then the next byte. The game's decompressor ignores the bit above that (home/decompress.asm),
// so a long command is at most 512 bytes. $ff ends the data.

const LZ_LITERAL = 0;
const LZ_LONG = 7;
const LZ_END = 0xff;
const LONG_MAX = 512;

// The compressed size of `length` bytes.
export function literalSize(length: number): number {
	return length + 2 * Math.ceil(length / LONG_MAX) + 1;
}

export function compressLiteral(data: Uint8Array): Uint8Array {
	const out: number[] = [];
	for (let at = 0; at < data.length; at += LONG_MAX) {
		const chunk = data.subarray(at, at + LONG_MAX);
		const n = chunk.length - 1;
		out.push((LZ_LONG << 5) | (LZ_LITERAL << 2) | (n >> 8), n & 0xff, ...chunk);
	}
	out.push(LZ_END);
	return Uint8Array.from(out);
}

// The game's whole format, for the tests to read the build's own pics with.
export function decompress(data: Uint8Array, start = 0): Uint8Array {
	const out: number[] = [];
	let at = start;
	for (;;) {
		const byte = data[at++]!;
		if (byte === LZ_END) break;
		let cmd = byte >> 5;
		let length: number;
		if (cmd === LZ_LONG) {
			cmd = (byte >> 2) & 7;
			length = (((byte & 1) << 8) | data[at++]!) + 1; // as the game reads it
		} else length = (byte & 0x1f) + 1;
		switch (cmd) {
			case 0: // literal
				for (let i = 0; i < length; i++) out.push(data[at++]!);
				break;
			case 1: { // a byte, then the length again of it (home/decompress.asm)
				const b = data[at++]!;
				for (let i = 0; i < length + 1; i++) out.push(b);
				break;
			}
			case 2: { // two bytes, then the length again repeating them (home/decompress.asm)
				const a = data[at++]!, b = data[at++]!;
				for (let i = 0; i < length + 2; i++) out.push(i & 1 ? b : a);
				break;
			}
			case 3: // zeros
				for (let i = 0; i < length; i++) out.push(0);
				break;
			default: { // 4 repeat, 5 bit-reversed repeat, 6 backwards repeat
				let from: number;
				const o = data[at++]!;
				if (o & 0x80) from = out.length - (o & 0x7f) - 1;
				else from = (o << 8) | data[at++]!;
				for (let i = 0; i < length; i++) {
					if (cmd === 4) out.push(out[from + i]!);
					else if (cmd === 5) {
						let b = out[from + i]!, r = 0;
						for (let k = 0; k < 8; k++) r |= ((b >> k) & 1) << (7 - k);
						out.push(r);
					} else out.push(out[from - i]!);
				}
			}
		}
	}
	return Uint8Array.from(out);
}
