// PNG reading and writing, with no canvas, so the same code runs in the browser and in Node.

import { unzlibSync, zlibSync } from "fflate";

export interface Image {
	width: number;
	height: number;
	// Four bytes a pixel: red, green, blue, alpha.
	rgba: Uint8Array;
}

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

export class PngError extends Error {}

function u32(b: Uint8Array, at: number): number {
	return ((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0;
}

export function decodePng(bytes: Uint8Array): Image {
	if (bytes.length < 8 || SIGNATURE.some((v, i) => bytes[i] !== v)) {
		throw new PngError("not a PNG file");
	}
	let width = 0;
	let height = 0;
	let depth = 0;
	let colorType = 0;
	let interlace = 0;
	let palette: Uint8Array | undefined;
	let paletteAlpha: Uint8Array | undefined;
	let transparentGray: number | undefined;
	let transparentRgb: [number, number, number] | undefined;
	const data: Uint8Array[] = [];
	let at = 8;
	while (at + 8 <= bytes.length) {
		const length = u32(bytes, at);
		const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
		const body = bytes.subarray(at + 8, at + 8 + length);
		if (body.length !== length) throw new PngError("the file is cut short");
		if (type === "IHDR") {
			width = u32(body, 0);
			height = u32(body, 4);
			depth = body[8]!;
			colorType = body[9]!;
			interlace = body[12]!;
		} else if (type === "PLTE") {
			palette = body.slice();
		} else if (type === "tRNS") {
			if (colorType === 3) paletteAlpha = body.slice();
			else if (colorType === 0) transparentGray = (body[0]! << 8) | body[1]!;
			else if (colorType === 2) {
				transparentRgb = [(body[0]! << 8) | body[1]!, (body[2]! << 8) | body[3]!, (body[4]! << 8) | body[5]!];
			}
		} else if (type === "IDAT") {
			data.push(body);
		} else if (type === "IEND") {
			break;
		}
		at += 12 + length;
	}
	if (!width || !height) throw new PngError("the file has no image header");
	if (interlace) throw new PngError("interlaced PNGs aren't supported; save it without interlacing");
	const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
	if (!channels) throw new PngError(`unknown PNG color type ${colorType}`);
	if (colorType === 3 && !palette) throw new PngError("an indexed PNG with no palette");

	const joined = new Uint8Array(data.reduce((n, d) => n + d.length, 0));
	let o = 0;
	for (const d of data) {
		joined.set(d, o);
		o += d.length;
	}
	const raw = unzlibSync(joined);
	const bitsPerPixel = channels * depth;
	const stride = Math.ceil((width * bitsPerPixel) / 8);
	const bpp = Math.max(1, bitsPerPixel >> 3);
	if (raw.length < (stride + 1) * height) throw new PngError("the image data is cut short");

	// Undo the per-row filters in place.
	const rows = new Uint8Array(stride * height);
	for (let y = 0; y < height; y++) {
		const filter = raw[y * (stride + 1)]!;
		const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
		const row = rows.subarray(y * stride, (y + 1) * stride);
		const up = y ? rows.subarray((y - 1) * stride, y * stride) : undefined;
		for (let x = 0; x < stride; x++) {
			const a = x >= bpp ? row[x - bpp]! : 0;
			const b = up ? up[x]! : 0;
			const c = up && x >= bpp ? up[x - bpp]! : 0;
			let v = src[x]!;
			if (filter === 1) v += a;
			else if (filter === 2) v += b;
			else if (filter === 3) v += (a + b) >> 1;
			else if (filter === 4) {
				const p = a + b - c;
				const pa = Math.abs(p - a);
				const pb = Math.abs(p - b);
				const pc = Math.abs(p - c);
				v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
			} else if (filter !== 0) throw new PngError(`unknown row filter ${filter}`);
			row[x] = v & 0xff;
		}
	}

	const sample = (y: number, i: number): number => {
		const row = y * stride;
		if (depth === 8) return rows[row + i]!;
		if (depth === 16) return (rows[row + i * 2]! << 8) | rows[row + i * 2 + 1]!;
		const bit = i * depth;
		return (rows[row + (bit >> 3)]! >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
	};
	const max = (1 << depth) - 1;
	const to8 = (v: number) => (depth === 16 ? v >> 8 : Math.round((v * 255) / max));

	const rgba = new Uint8Array(width * height * 4);
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const p = (y * width + x) * 4;
			const i = x * channels;
			let r: number, g: number, b: number, a = 255;
			if (colorType === 3) {
				const index = sample(y, i);
				if (index * 3 + 2 >= palette!.length) throw new PngError(`pixel (${x}, ${y}) uses a color the palette lacks`);
				r = palette![index * 3]!;
				g = palette![index * 3 + 1]!;
				b = palette![index * 3 + 2]!;
				if (paletteAlpha && index < paletteAlpha.length) a = paletteAlpha[index]!;
			} else if (colorType === 0 || colorType === 4) {
				const v = sample(y, i);
				r = g = b = to8(v);
				if (colorType === 4) a = to8(sample(y, i + 1));
				else if (v === transparentGray) a = 0;
			} else {
				const rv = sample(y, i);
				const gv = sample(y, i + 1);
				const bv = sample(y, i + 2);
				r = to8(rv);
				g = to8(gv);
				b = to8(bv);
				if (colorType === 6) a = to8(sample(y, i + 3));
				else if (transparentRgb && rv === transparentRgb[0] && gv === transparentRgb[1] && bv === transparentRgb[2]) a = 0;
			}
			rgba[p] = r;
			rgba[p + 1] = g;
			rgba[p + 2] = b;
			rgba[p + 3] = a;
		}
	}
	return { width, height, rgba };
}

const CRC_TABLE = (() => {
	const t = new Uint32Array(256);
	for (let n = 0; n < 256; n++) {
		let c = n;
		for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		t[n] = c >>> 0;
	}
	return t;
})();

function crc32(parts: Uint8Array[]): number {
	let c = 0xffffffff;
	for (const part of parts) for (const byte of part) c = CRC_TABLE[(c ^ byte) & 0xff]! ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, body: Uint8Array): Uint8Array {
	const out = new Uint8Array(12 + body.length);
	const view = new DataView(out.buffer);
	view.setUint32(0, body.length);
	const name = new TextEncoder().encode(type);
	out.set(name, 4);
	out.set(body, 8);
	view.setUint32(8 + body.length, crc32([name, body]));
	return out;
}

// An RGBA PNG of the image, unfiltered.
export function encodePng(image: Image): Uint8Array {
	const { width, height, rgba } = image;
	const header = new Uint8Array(13);
	const view = new DataView(header.buffer);
	view.setUint32(0, width);
	view.setUint32(4, height);
	header[8] = 8;
	header[9] = 6;
	const raw = new Uint8Array((width * 4 + 1) * height);
	for (let y = 0; y < height; y++) raw.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
	const parts = [new Uint8Array(SIGNATURE), chunk("IHDR", header), chunk("IDAT", zlibSync(raw)), chunk("IEND", new Uint8Array(0))];
	const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
	let o = 0;
	for (const p of parts) {
		out.set(p, o);
		o += p.length;
	}
	return out;
}
