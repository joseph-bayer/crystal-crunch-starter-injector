import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { TooltipProvider } from "@/components/ui/tooltip";

import { App } from "./App";
import "./index.css";

// Light or dark as the system is
const dark = window.matchMedia("(prefers-color-scheme: dark)");
const applyTheme = () => document.documentElement.classList.toggle("dark", dark.matches);
applyTheme();
dark.addEventListener("change", applyTheme);

createRoot(document.getElementById("root")!).render(
	<StrictMode>
		<TooltipProvider delayDuration={300}>
			<App />
		</TooltipProvider>
	</StrictMode>,
);
