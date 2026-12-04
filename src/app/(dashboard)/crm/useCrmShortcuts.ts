"use client";

import { useEffect, useEffectEvent } from "react";
import { matchCrmShortcut, type CrmShortcut } from "@/modules/crm/shortcuts";

const TYPING = "input, textarea, select, [contenteditable]:not([contenteditable='false'])";

/**
 * Escuta os atalhos do CRM. Em campo de texto ou com diálogo aberto as teclas
 * são de quem está ali, e tecla que um componente já tratou não vale de novo.
 * Quem usa o atalho chama `preventDefault()`.
 */
export function useCrmShortcuts(handler: (shortcut: CrmShortcut, event: KeyboardEvent) => void) {
  const handle = useEffectEvent((event: KeyboardEvent) => {
    if (!event.key || event.defaultPrevented || event.isComposing) return;
    if ((event.target instanceof Element && event.target.closest(TYPING)) || document.querySelector("dialog[open]")) return;
    const { key, ctrlKey, metaKey, altKey, shiftKey } = event;
    const shortcut = matchCrmShortcut({ key, ctrlKey, metaKey, altKey, shiftKey, altGraph: event.getModifierState?.("AltGraph") });
    if (shortcut) handler(shortcut, event);
  });

  useEffect(() => {
    const listener = (event: KeyboardEvent) => handle(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);
}

/** Só para texto que aparece depois de uma interação: no servidor não há `navigator`. */
export const isMacKeyboard = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
