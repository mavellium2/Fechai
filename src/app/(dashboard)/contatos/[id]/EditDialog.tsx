"use client";

import { useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";

/** Botão que abre a edição de um bloco. O conteúdo só existe com o diálogo aberto. */
export function EditDialog({ label, title, icon = "edit", children }: { label: string; title: string; icon?: "edit" | "add"; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const Icon = icon === "add" ? Plus : Pencil;
  return (
    <>
      <Button type="button" variant="action" size="sm" className="min-h-11" onClick={() => setOpen(true)}><Icon size={14} aria-hidden />{label}</Button>
      <Modal open={open} onClose={() => setOpen(false)} title={title} size="wide">{open && children}</Modal>
    </>
  );
}
