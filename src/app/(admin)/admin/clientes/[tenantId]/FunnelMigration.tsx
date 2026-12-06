"use client";

import { useState, useTransition } from "react";
import { FormFeedback } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/confirm-dialog";
import type { MigrationPreview } from "@/modules/opportunities/migration";
import { applyFunnels, previewFunnels, toggleFunnelBoard, undoFunnels } from "./funnel-actions";

const count = (value: number) => value.toLocaleString("pt-BR");

/** Migração do CRM para os funis: simular, conferir a contagem, aplicar ou desfazer. */
export function FunnelMigration({ tenantId, tenantName, migratedAt, boardEnabled }: {
  tenantId: string; tenantName: string; migratedAt: string | null; boardEnabled: boolean;
}) {
  const [preview, setPreview] = useState<MigrationPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function simulate() {
    setError(null);
    setInfo(null);
    start(async () => {
      const result = await previewFunnels(tenantId);
      if (result.ok) setPreview(result.preview);
      else { setPreview(null); setError(result.error); }
    });
  }

  async function change(action: typeof applyFunnels) {
    setError(null);
    setInfo(null);
    const result = await action(tenantId);
    if (!result.ok) return setError(result.error);
    setPreview(null);
    setInfo(result.info);
  }

  const idle = preview && !preview.create && !preview.update && !preview.remove && preview.migratedAt;

  return (
    <section className="space-y-3 border-t border-white/10 pt-5">
      <div>
        <p className="text-sm font-medium text-white/85">Funis de oportunidades</p>
        <p className="mt-1 text-sm text-white/50">
          Leva os leads do CRM para o funil Primeira avaliação. O quadro atual, as conversas e os relatórios não mudam, e dá para desfazer.
          {" "}{migratedAt ? `Migrado em ${migratedAt}.` : "Este cliente ainda não foi migrado."}
          {boardEnabled && " O CRM com funis está ligado: para simular ou desfazer, desligue antes."}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {migratedAt && (
          <ConfirmButton size="sm" variant="outline"
            confirm={boardEnabled ? {
              title: "Voltar ao CRM anterior",
              description: `${tenantName} volta a ver o quadro antigo. As oportunidades ficam guardadas, mas ligar de novo realinha as criadas pela migração com o CRM antigo.`,
              confirmLabel: "Desligar", tone: "danger",
            } : {
              title: "Ligar o CRM com funis",
              description: `${tenantName} passa a ver o quadro com funis em CRM. Antes de ligar, os funis são atualizados pela situação atual.`,
              confirmLabel: "Ligar", tone: "default",
            }}
            onConfirm={() => change((id) => toggleFunnelBoard(id, !boardEnabled))}>
            {boardEnabled ? "Desligar CRM com funis" : "Ligar CRM com funis"}
          </ConfirmButton>
        )}
        {!boardEnabled && <Button size="sm" variant="outline" onClick={simulate} loading={pending}>Simular</Button>}
        {preview && !idle && (
          <ConfirmButton size="sm" variant="default"
            confirm={{
              title: preview.migratedAt ? "Atualizar os funis" : "Aplicar a migração",
              description: `${tenantName}: criar ${count(preview.create)}, mudar ${count(preview.update)} e remover ${count(preview.remove)} oportunidades.`,
              confirmLabel: preview.migratedAt ? "Atualizar" : "Aplicar",
              tone: "default",
            }}
            onConfirm={() => change(applyFunnels)}>
            {preview.migratedAt ? "Atualizar pela situação atual" : "Aplicar migração"}
          </ConfirmButton>
        )}
        {migratedAt && !boardEnabled && (
          <ConfirmButton size="sm"
            confirm={{
              title: "Desfazer a migração",
              description: `Apaga as oportunidades criadas pela migração de ${tenantName}. Leads, conversas e o CRM atual continuam como estão.`,
              confirmLabel: "Desfazer",
              tone: "danger",
            }}
            onConfirm={() => change(undoFunnels)}>
            Desfazer
          </ConfirmButton>
        )}
      </div>
      <FormFeedback error={error} info={info} />
      {preview && (
        <div className="space-y-2" aria-live="polite">
          <p className="text-sm text-white/70">
            Simulação (nada foi gravado): {count(preview.total)} leads viram oportunidade
            {preview.skipped ? ` e ${count(preview.skipped)} ficam de fora por não serem clientes em potencial` : ""}.
            {idle ? " Os funis já estão iguais ao CRM." : ` Aplicar agora cria ${count(preview.create)}, muda ${count(preview.update)} e remove ${count(preview.remove)}.`}
          </p>
          {preview.rows.length > 0 && (
            <div className="overflow-x-auto rounded-control border border-white/10">
              <table className="w-full min-w-[28rem] text-sm">
                <caption className="sr-only">Contagem por etapa na simulação</caption>
                <thead>
                  <tr className="border-b border-white/10 text-left text-white/50">
                    <th scope="col" className="px-3 py-2 font-medium">Etapa hoje</th>
                    <th scope="col" className="px-3 py-2 font-medium">Coluna no funil</th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">Leads</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.map((row) => (
                    <tr key={`${row.from}:${row.to}`} className="border-b border-white/5 last:border-0">
                      <td className="px-3 py-2 text-white/80 [overflow-wrap:anywhere]">{row.from}</td>
                      <td className="px-3 py-2 text-white/80 [overflow-wrap:anywhere]">
                        {row.to}{row.extraColumn && <span className="text-white/45"> (coluna extra)</span>}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-white/80">{count(row.count)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
