import { cn } from "@/lib/utils";
import { actionFocus } from "./action";

/** Aparência das abas de uma tela, igual quando a aba é botão (`ViewTabs`) e quando é link (`ViewTabLinks`). */
export const viewTabBar = "relative flex gap-1 overflow-x-auto overflow-y-hidden border-b border-line";

export const viewTabClass = (on: boolean) => cn(
  "-mb-px inline-flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-3 py-3 text-sm font-medium transition-colors",
  "focus-visible:rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset", actionFocus,
  on
    ? "border-signal-ink text-fg panel:border-signal"
    : "border-transparent text-muted hover:text-fg",
);

export const viewTabIcon = (on: boolean) => (on ? "text-signal-ink panel:text-signal" : undefined);
