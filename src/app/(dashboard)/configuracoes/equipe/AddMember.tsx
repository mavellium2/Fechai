"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Modal } from "@/components/ui/modal";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { CreateMemberForm, type Access } from "./CreateMemberForm";
import { InviteForm } from "./InviteForm";

type Option = { value: string; label: string };

const MODES = [
  { value: "create" as const, label: "Criar usuário" },
  { value: "invite" as const, label: "Convidar por e-mail" },
];

/**
 * Botão "+" da tela Equipe e o modal com os dois jeitos de colocar alguém na
 * conta. `full` = mensagem do limite do plano.
 */
export function AddMember({ roleOptions, units, full }: { roleOptions: Option[]; units: Option[]; full: string | null }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"create" | "invite">("create");
  // Mostrado uma vez para quem criou repassar: o servidor guarda só o hash. Mora
  // aqui porque o formulário some quando o usuário novo ocupa a última vaga.
  const [access, setAccess] = useState<Access | null>(null);

  function close() {
    setOpen(false);
    setAccess(null);
  }

  return (
    <>
      <Button type="button" size="sm" variant="soft" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <Plus size={16} aria-hidden />
        Adicionar pessoa
      </Button>
      <Modal
        open={open}
        onClose={close}
        size="wide"
        title={access ? "Usuário criado" : "Adicionar pessoa"}
        description={access
          ? "Passe o acesso para a pessoa. A senha não aparece de novo depois que você fechar."
          : full
            ? undefined
            : mode === "create"
            ? "Preencha os dados e uma senha temporária: a pessoa já pode entrar."
            : "A pessoa recebe um e-mail com o link para criar a senha."}
      >
        {open && (access ? (
          <div className="space-y-4">
            <dl className="space-y-2 rounded-lg border border-white/10 p-4 text-sm">
              <div><dt className="text-white/55">E-mail</dt><dd className="break-all font-mono text-white">{access.email}</dd></div>
              <div><dt className="text-white/55">Senha temporária</dt><dd className="break-all font-mono text-white">{access.password}</dd></div>
            </dl>
            <div className="flex flex-wrap justify-end gap-2">
              <CopyButton value={`E-mail: ${access.email}\nSenha temporária: ${access.password}`} size="sm" variant="soft" label="Copiar acesso" />
              <Button type="button" size="sm" variant="ghost" onClick={close}>Concluir</Button>
            </div>
          </div>
        ) : full ? (
          <p className="text-sm text-white/70">{full}</p>
        ) : (
          <div className="space-y-5">
            <SegmentedControl label="Como adicionar" value={mode} options={MODES} onSelect={setMode} />
            {mode === "create"
              ? <CreateMemberForm roleOptions={roleOptions} units={units} onCreated={setAccess} />
              : <InviteForm roleOptions={roleOptions} units={units} />}
          </div>
        ))}
      </Modal>
    </>
  );
}
