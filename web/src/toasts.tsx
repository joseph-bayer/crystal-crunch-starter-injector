// Notices that pop up in the page's corner: one that something worked fades after a few seconds, an
// error stays until it's closed.

import { CircleAlert, CircleCheck, X } from "lucide-react";
import { useCallback, useState } from "react";

import { cn } from "@/lib/utils";

const FADE_MS = 4000;

export type ToastKind = "done" | "error";

interface Toast {
	id: number;
	text: string;
	kind: ToastKind;
}

let nextId = 0;

export function useToasts() {
	const [toasts, setToasts] = useState<Toast[]>([]);
	const close = useCallback((id: number) => setToasts((list) => list.filter((t) => t.id !== id)), []);
	const show = useCallback(
		(text: string, kind: ToastKind = "done") => {
			const id = ++nextId;
			setToasts((list) => [...list, { id, text, kind }]);
			if (kind === "done") setTimeout(() => close(id), FADE_MS);
		},
		[close],
	);
	return { toasts, show, close };
}

export function Toasts({ toasts, onClose }: { toasts: Toast[]; onClose: (id: number) => void }) {
	return (
		<div className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-96 max-w-[calc(100vw-2rem)] flex-col gap-2">
			{toasts.map((t) => (
				<div key={t.id} role={t.kind === "error" ? "alert" : "status"}
					className={cn("pointer-events-auto flex items-start gap-2 rounded-md border bg-popover p-3 text-sm text-popover-foreground shadow-lg", t.kind === "error" && "border-destructive/60")}>
					{t.kind === "error" ? <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" /> : <CircleCheck className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />}
					<span className="flex-1">{t.text}</span>
					<button type="button" className="rounded-sm text-muted-foreground hover:text-foreground" aria-label="Close" onClick={() => onClose(t.id)}>
						<X className="size-4" />
					</button>
				</div>
			))}
		</div>
	);
}
