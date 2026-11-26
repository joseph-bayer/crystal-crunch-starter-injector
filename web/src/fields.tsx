// Small form pieces: labelled fields with their problems beneath, native selects and number inputs,
// a picture drawn pixel for pixel, and the move picker with its marks.

import { Ban, ChevronDown, Disc3, Egg, GraduationCap, Search, Upload } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

import type { Pixel } from "../../src/core/art.ts";
import type { Image } from "../../src/core/png.ts";
import type { Problem } from "../../src/core/validate.ts";
import { cn } from "@/lib/utils";

import type { Mark } from "./moves";

export const inputClass =
	"h-8 rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50";

export function Field({ label, problems = [], children, className }: { label: string; problems?: Problem[]; children: ReactNode; className?: string }) {
	return (
		<label className={cn("flex flex-col gap-1 text-sm", className)}>
			<span className="text-xs font-medium text-muted-foreground">{label}</span>
			{children}
			<Problems problems={problems} />
		</label>
	);
}

export function Problems({ problems }: { problems: Problem[] }) {
	if (!problems.length) return null;
	return (
		<ul className="flex flex-col gap-0.5">
			{problems.map((p, i) => (
				<li key={i} className="text-xs text-destructive">
					{p.line ? `Line ${p.line}: ` : ""}
					{p.message}
				</li>
			))}
		</ul>
	);
}

export function TextInput({ value, onChange, className, ...rest }: { value: string; onChange: (v: string) => void; className?: string; placeholder?: string; maxLength?: number }) {
	return <input className={cn(inputClass, className)} value={value} onChange={(e) => onChange(e.target.value)} {...rest} />;
}

export function NumberInput({ value, onChange, min, max, className }: { value: number | undefined; onChange: (v: number) => void; min?: number; max?: number; className?: string }) {
	const [draft, setDraft] = useState(value === undefined ? "" : String(value));
	useEffect(() => {
		setDraft(value === undefined ? "" : String(value));
	}, [value]);
	return (
		<input
			type="number"
			className={cn(inputClass, "w-20", className)}
			value={draft}
			min={min}
			max={max}
			onChange={(e) => {
				setDraft(e.target.value);
				const n = Number(e.target.value);
				if (e.target.value !== "" && Number.isFinite(n)) onChange(n);
			}}
		/>
	);
}

export interface Option {
	value: string;
	label: string;
}

// Whether a file's name ends in one of these extensions (".asm,.pal"); with none given, any file
const matches = (file: File, accept: string) => !accept || accept.split(",").some((ext) => file.name.toLowerCase().endsWith(ext.trim().toLowerCase()));

// A link that uploads one file: a text file or palette from another project, say.
export function UploadLink({ accept, label, onFile }: { accept: string; label: string; onFile: (file: File) => void }) {
	return (
		<label className="inline-flex w-fit cursor-pointer items-center gap-1 text-xs text-primary hover:underline">
			<Upload className="size-3.5" /> {label}
			<input type="file" accept={accept} className="hidden" onChange={(e) => {
				const file = e.target.files?.[0];
				if (file) onFile(file);
				e.target.value = "";
			}} />
		</label>
	);
}

// Drop a file on what it wraps to upload it, outlined while one is over it. A file of another kind
// is left alone.
export function DropZone({ accept, onFile, children, className }: { accept: string; onFile: (file: File) => void; children: ReactNode; className?: string }) {
	const [over, setOver] = useState(false);
	return (
		<div
			className={cn("rounded-md outline-2 outline-offset-2", over ? "outline outline-primary" : "outline-transparent", className)}
			onDragOver={(e) => {
				if (![...e.dataTransfer.items].some((i) => i.kind === "file")) return;
				e.preventDefault();
				e.dataTransfer.dropEffect = "copy";
				setOver(true);
			}}
			onDragLeave={() => setOver(false)}
			onDrop={(e) => {
				if (![...e.dataTransfer.items].some((i) => i.kind === "file")) return;
				e.preventDefault();
				setOver(false);
				const file = [...e.dataTransfer.files].find((f) => matches(f, accept));
				if (file) onFile(file);
			}}>
			{children}
		</div>
	);
}

// A dropdown's list, drawn over the whole page (a card clips whatever overflows it) and kept by its
// button as the page scrolls. It opens upward when there's more room above, and stays on screen.
// matchWidth: as wide as the button at least
function Floating({ anchor, panel, matchWidth, className, children }: { anchor: RefObject<HTMLElement | null>; panel: RefObject<HTMLDivElement | null>; matchWidth?: boolean; className?: string; children: ReactNode }) {
	// Unseen but focusable until placed, so the search box's autoFocus takes
	const [at, setAt] = useState<CSSProperties>({ position: "fixed", top: 0, left: 0, opacity: 0 });
	useLayoutEffect(() => {
		const place = () => {
			const a = anchor.current?.getBoundingClientRect();
			const p = panel.current;
			if (!a || !p) return;
			const below = window.innerHeight - a.bottom;
			const up = below < p.offsetHeight + 8 && a.top > below;
			const left = Math.max(8, Math.min(a.left, window.innerWidth - p.offsetWidth - 8));
			setAt({ position: "fixed", left, ...(matchWidth && { width: a.width }), ...(up ? { bottom: window.innerHeight - a.top + 4 } : { top: a.bottom + 4 }) });
		};
		place();
		window.addEventListener("scroll", place, true);
		window.addEventListener("resize", place);
		return () => {
			window.removeEventListener("scroll", place, true);
			window.removeEventListener("resize", place);
		};
	}, [anchor, panel, matchWidth]);
	return createPortal(
		<div ref={panel} style={at} className={cn("z-50 rounded-md border bg-popover p-1 text-popover-foreground shadow-md", className)}>
			{children}
		</div>,
		document.body,
	);
}

// A dropdown with a search box: typing narrows the list (by name or constant), the arrow keys move
// through it, Enter picks and Escape closes. empty: the label of the blank choice, if there is one.
export function SelectInput({ value, options, onChange, className, empty }: { value: string; options: Option[]; onChange: (v: string) => void; className?: string; empty?: string }) {
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState("");
	const [active, setActive] = useState(0);
	const box = useRef<HTMLDivElement>(null);
	const panel = useRef<HTMLDivElement>(null);
	const list = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (!open) return;
		const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && !panel.current?.contains(e.target as Node) && setOpen(false);
		document.addEventListener("mousedown", close);
		return () => document.removeEventListener("mousedown", close);
	}, [open]);
	const all = useMemo(() => [...(empty !== undefined ? [{ value: "", label: empty }] : []), ...options], [options, empty]);
	const hits = useMemo(() => {
		const q = query.trim().toLowerCase();
		return q ? all.filter((o) => o.label.toLowerCase().includes(q) || o.value.toLowerCase().includes(q)) : all;
	}, [all, query]);
	// A block, not an expression: newer browsers' scrollIntoView returns a promise, which React would
	// take for a cleanup
	useEffect(() => {
		list.current?.children[active]?.scrollIntoView({ block: "nearest" });
	}, [active, open]);
	const current = all.find((o) => o.value === value);
	const show = () => {
		setQuery("");
		setActive(Math.max(0, all.findIndex((o) => o.value === value)));
		setOpen(true);
	};
	const pick = (v: string) => {
		onChange(v);
		setOpen(false);
	};
	return (
		<div ref={box} className={cn("relative", className)}>
			<button type="button" className={cn(inputClass, "flex w-full items-center justify-between gap-2 text-left")} onClick={() => (open ? setOpen(false) : show())}>
				<span className={cn("truncate", !current?.value && "text-muted-foreground")}>{current?.label ?? value}</span>
				<ChevronDown className="size-4 shrink-0 opacity-50" />
			</button>
			{open && (
				<Floating anchor={box} panel={panel} matchWidth className="min-w-56">
					<div className="flex items-center gap-1 px-1">
						<Search className="size-3.5 text-muted-foreground" />
						<input autoFocus className="h-7 w-full bg-transparent text-sm outline-none" placeholder="Find" value={query}
							onChange={(e) => (setQuery(e.target.value), setActive(0))}
							onKeyDown={(e) => {
								if (e.key === "ArrowDown") setActive((a) => Math.min(a + 1, hits.length - 1));
								else if (e.key === "ArrowUp") setActive((a) => Math.max(a - 1, 0));
								else if (e.key === "Enter" && hits[active]) pick(hits[active]!.value);
								else if (e.key === "Escape") setOpen(false);
								else return;
								e.preventDefault();
							}} />
					</div>
					<div ref={list} className="max-h-64 overflow-y-auto" role="listbox">
						{hits.map((o, i) => (
							<button type="button" role="option" aria-selected={o.value === value} key={o.value} onMouseEnter={() => setActive(i)} onClick={() => pick(o.value)}
								className={cn("flex w-full px-2 py-1 text-left text-sm", i === active && "bg-accent", o.value === value && "font-medium", !o.value && "text-muted-foreground")}>
								{o.label}
							</button>
						))}
					</div>
					{!hits.length && <p className="px-2 py-1 text-sm text-muted-foreground">Nothing matches</p>}
				</Floating>
			)}
		</div>
	);
}

// A picture at whole-pixel scale, with any pixels a problem names outlined.
// blank: the width and height a missing picture's box stands for (a front pic's, unless said)
export function Pixels({ image, scale = 3, marked = [], className, title, blank = [56, 56] }: { image: Image | undefined; scale?: number; marked?: Pixel[]; className?: string; title?: string; blank?: [number, number] }) {
	const ref = useRef<HTMLCanvasElement>(null);
	useEffect(() => {
		const canvas = ref.current;
		if (!canvas || !image) return;
		canvas.width = image.width * scale;
		canvas.height = image.height * scale;
		const ctx = canvas.getContext("2d")!;
		const data = new ImageData(new Uint8ClampedArray(image.rgba), image.width, image.height);
		const small = document.createElement("canvas");
		small.width = image.width;
		small.height = image.height;
		small.getContext("2d")!.putImageData(data, 0, 0);
		ctx.imageSmoothingEnabled = false;
		ctx.clearRect(0, 0, canvas.width, canvas.height);
		ctx.drawImage(small, 0, 0, canvas.width, canvas.height);
		ctx.strokeStyle = "#e11d48";
		ctx.lineWidth = 2;
		for (const p of marked) ctx.strokeRect(p.x * scale - 1, p.y * scale - 1, scale + 2, scale + 2);
	}, [image, scale, marked]);
	if (!image) return <div className={cn("grid place-items-center rounded-md border border-dashed p-2 text-center text-xs text-muted-foreground", className)} style={{ width: blank[0] * scale, height: blank[1] * scale }}>{title ?? "no picture"}</div>;
	return <canvas ref={ref} className={cn("pixelated", className)} title={title} />;
}

// A species' overworld sprite for a list row: its first frame, in its own colors, at double size.
// Its pictures load once the row scrolls into view.
export function ListIcon({ look }: { look: () => Promise<[Image, Image] | undefined> }) {
	const ref = useRef<HTMLSpanElement>(null);
	const [image, setImage] = useState<Image>();
	useEffect(() => {
		const el = ref.current;
		if (!el) return;
		let live = true;
		const seen = new IntersectionObserver(([e]) => {
			if (!e?.isIntersecting) return;
			seen.disconnect();
			look().then((frames) => live && setImage(frames?.[0]));
		});
		seen.observe(el);
		return () => {
			live = false;
			seen.disconnect();
		};
	}, [look]);
	return <span ref={ref} className="inline-block size-8 shrink-0">{image && <Pixels image={image} scale={2} />}</span>;
}

// The overworld sprite: the icon's two frames, taking turns.
export function Walking({ frames, scale = 3 }: { frames: [Image, Image] | undefined; scale?: number }) {
	const [frame, setFrame] = useState(0);
	useEffect(() => {
		const t = setInterval(() => setFrame((f) => 1 - f), 300);
		return () => clearInterval(t);
	}, []);
	return <Pixels image={frames?.[frame]} scale={scale} title="no icon" blank={[16, 16]} />;
}

export function MarkIcons({ mark }: { mark: Mark | undefined }) {
	const parts: ReactNode[] = [];
	if (mark?.level !== undefined) parts.push(<span key="lv" className="tabular-nums">Lv {mark.level}</span>);
	if (mark?.machine) parts.push(<Disc3 key="tm" className="size-3.5" aria-label={mark.machine === "tm" ? "TM" : "HM"} />);
	if (mark?.tutor) parts.push(<GraduationCap key="tutor" className="size-3.5" aria-label="tutor" />);
	if (mark?.egg) parts.push(<Egg key="egg" className="size-3.5" aria-label="egg move" />);
	if (!parts.length) parts.push(<Ban key="no" className="size-3.5 text-destructive" aria-label="can't learn it" />);
	return <span className="flex items-center gap-1 text-xs text-muted-foreground">{parts}</span>;
}

// A move, picked from every move in the game; each shows how this species learns it.
// locked: the move can't be changed (a form hangs on it)
export function MovePicker({ value, moves, marks, onChange, locked }: { value: string; moves: Option[]; marks: Map<string, Mark>; onChange: (v: string) => void; locked?: boolean }) {
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState("");
	const box = useRef<HTMLDivElement>(null);
	const panel = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (!open) return;
		const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && !panel.current?.contains(e.target as Node) && setOpen(false);
		document.addEventListener("mousedown", close);
		return () => document.removeEventListener("mousedown", close);
	}, [open]);
	// Learnable moves first, then the rest
	const sorted = useMemo(() => {
		const q = query.trim().toLowerCase();
		const hits = moves.filter((m) => !q || m.label.toLowerCase().includes(q) || m.value.toLowerCase().includes(q));
		const rank = (m: Option) => (marks.get(m.value) ? 0 : 1);
		return hits.sort((a, b) => rank(a) - rank(b));
	}, [moves, marks, query]);
	const current = moves.find((m) => m.value === value);
	return (
		<div ref={box} className="relative">
			<button type="button" disabled={locked} title={locked ? "Its form hangs on this move" : undefined} className={cn(inputClass, "flex w-full items-center justify-between gap-2 text-left disabled:opacity-70")} onClick={() => setOpen(!open)}>
				<span>{current?.label ?? "—"}{locked && " 🔒"}</span>
				{current && <MarkIcons mark={marks.get(current.value)} />}
			</button>
			{open && (
				<Floating anchor={box} panel={panel} className="w-72">
					<div className="flex items-center gap-1 px-1">
						<Search className="size-3.5 text-muted-foreground" />
						<input autoFocus className="h-7 w-full bg-transparent text-sm outline-none" placeholder="Find a move" value={query} onChange={(e) => setQuery(e.target.value)} />
					</div>
					<div className="max-h-64 overflow-y-auto">
						<button type="button" className="flex w-full px-2 py-1 text-left text-sm text-muted-foreground hover:bg-accent" onClick={() => (onChange(""), setOpen(false))}>
							— (none)
						</button>
						{sorted.map((m) => (
							<button type="button" key={m.value} className="flex w-full items-center justify-between gap-2 px-2 py-1 text-left text-sm hover:bg-accent" onClick={() => (onChange(m.value), setOpen(false))}>
								<span>{m.label}</span>
								<MarkIcons mark={marks.get(m.value)} />
							</button>
						))}
					</div>
				</Floating>
			)}
		</div>
	);
}
