"use client";

import { useRef, useState, useTransition } from "react";
import { ShieldAlert, Trash2 } from "lucide-react";
import type { TenantAccount } from "@/modules/admin/service";
import { Button } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/confirm-dialog";
import { TenantDownloadButton } from "../TenantDownloadButton";
import { deleteTenantAccount, suspendTenant } from "../../../actions";

/** Exportação, suspensão e exclusão definitiva da conta. */
export function AccountAdmin({ account: t }: { account: TenantAccount }) {
  const [pending, start] = useTransition();
  const suspended = t.status === "suspended";
  const isAdminAccount = t.users.some((user) => user.role === "SUPERADMIN");

  // Exclusão definitiva: diálogo próprio (em vez de ConfirmButton) porque aqui
  // não basta um "confirmar" — o admin digita o nome da conta. A lista tem
  // nomes parecidos e não há desfazer.
  const deleteDialog = useRef<HTMLDialogElement>(null);
  const [deleteTyped, setDeleteTyped] = useState("");
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const deleteArmed = deleteTyped.trim() === t.name.trim();

  function openDelete() {
    setDeleteTyped("");
    setDeleteError(null);
    deleteDialog.current?.showModal();
  }

  function confirmDelete() {
    if (!deleteArmed) return;
    setDeleteError(null);
    start(async () => {
      // Deu certo, a action leva para a lista; só volta resultado quando recusa.
      const result = await deleteTenantAccount(t.id);
      // O motivo aparece no próprio diálogo, onde o admin está olhando.
      if (result && !result.ok) setDeleteError(result.error ?? "Não foi possível excluir o cliente.");
    });
  }

  return (
    <div className="space-y-6">
      <TenantDownloadButton tenantId={t.id} />

      <section className="border-t border-white/10 pt-5">
        <p className="text-sm font-medium text-white/85">{suspended ? "Cliente suspenso" : "Suspensão"}</p>
        <p className="mt-1 max-w-prose text-sm text-white/50">
          {suspended
            ? "O painel está bloqueado e o agente não atende. Reative, ou exclua o cliente de vez."
            : "Bloqueia o painel e para o agente, sem apagar nada. A exclusão só aparece com o cliente suspenso."}
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <ConfirmButton
            size="sm"
            variant={suspended ? "outline" : "destructive"}
            disabled={pending}
            confirm={
              suspended
                ? {
                    title: `Reativar ${t.name}?`,
                    description:
                      "O cliente volta a acessar o painel e o agente volta a responder os leads.",
                    confirmLabel: "Reativar cliente",
                  }
                : {
                    title: `Suspender ${t.name}?`,
                    description:
                      "A pessoa é bloqueada do painel na próxima navegação e o agente para de atender. Dá para reativar depois.",
                    confirmLabel: "Suspender cliente",
                    tone: "danger",
                  }
            }
            onConfirm={() => start(() => suspendTenant(t.id, !suspended))}
          >
            {suspended ? "Reativar" : "Suspender"}
          </ConfirmButton>

          {/* Só depois de suspensa — conta de admin inclusive. A action
              revalida no servidor (e recusa se for a última conta de
              admin da plataforma); isto é só a tela. */}
          {suspended && (
            <Button
              size="sm"
              variant="destructive"
              disabled={pending}
              title="Excluir este cliente e todos os seus dados, definitivamente"
              onClick={openDelete}
            >
              <Trash2 size={15} aria-hidden />
              Excluir
            </Button>
          )}
        </div>
      </section>

      <dialog
        ref={deleteDialog}
        aria-labelledby={`${t.id}-excluir-titulo`}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-surface border border-white/15 bg-ink p-6 text-left text-white backdrop:bg-ink/70"
        onClose={() => {
          setDeleteTyped("");
          setDeleteError(null);
        }}
      >
        <h2 id={`${t.id}-excluir-titulo`} className="font-display text-lg font-semibold">
          Excluir {t.name} definitivamente?
        </h2>

        {/* Conta de admin é outra conversa: quem apaga uma conta de cliente
            perde os dados de um cliente; quem apaga uma de admin tira o
            acesso ao painel de outra pessoa da equipe. O aviso é separado
            porque o parágrafo abaixo (leads, conversas) não descreve o que
            realmente está em jogo aqui. */}
        {isAdminAccount && (
          <p className="mt-3 flex gap-2 rounded-surface border border-warn/30 bg-warn/10 px-3 py-2 text-sm leading-relaxed text-white/80">
            <ShieldAlert size={16} aria-hidden className="mt-0.5 shrink-0 text-warn" />
            <span>
              Esta é uma <strong className="text-white">conta de admin</strong>. Excluí-la remove
              o acesso dessa pessoa ao painel da plataforma. Se for a última conta de admin, a
              exclusão é recusada — ninguém ficaria com acesso ao /admin.
            </span>
          </p>
        )}

        <p className="mt-2 text-sm leading-relaxed text-white/65">
          Apaga o cliente e tudo que pertence a ele: {t._count.users} usuário
          {t._count.users === 1 ? "" : "s"}, {t._count.leads} lead
          {t._count.leads === 1 ? "" : "s"}, {t._count.conversations} conversa
          {t._count.conversations === 1 ? "" : "s"} com todo o histórico, agentes, base de
          conhecimento, agendamentos e credenciais de integração. O WhatsApp é desconectado e os
          arquivos saem da CDN. <strong className="text-white">Não há como desfazer.</strong>
        </p>

        <label
          htmlFor={`${t.id}-excluir-nome`}
          className="mt-4 block font-mono text-micro uppercase tracking-wide text-white/55"
        >
          Digite <span className="text-white">{t.name}</span> para confirmar
        </label>
        <input
          id={`${t.id}-excluir-nome`}
          type="text"
          autoComplete="off"
          value={deleteTyped}
          disabled={pending}
          onChange={(e) => setDeleteTyped(e.target.value)}
          className="mt-1.5 w-full rounded-control border border-white/10 bg-white/5 px-3 py-2 text-sm text-white focus:border-danger focus:outline-none focus-visible:ring-2 focus-visible:ring-danger"
        />

        {deleteError && (
          <p role="alert" className="mt-3 font-mono text-micro text-danger">
            {deleteError}
          </p>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <Button
            variant="ghost"
            disabled={pending}
            onClick={() => deleteDialog.current?.close()}
          >
            Cancelar
          </Button>
          <Button
            variant="destructive"
            disabled={!deleteArmed}
            loading={pending}
            loadingLabel="Excluindo cliente"
            onClick={confirmDelete}
          >
            Excluir para sempre
          </Button>
        </div>
      </dialog>
    </div>
  );
}
