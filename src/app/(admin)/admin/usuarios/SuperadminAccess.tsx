"use client";

import { useState, useTransition } from "react";
import { ShieldCheck, ShieldOff } from "lucide-react";
import { FormFeedback } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { useSaveFeedback } from "@/components/ui/toast";
import type { Promotion } from "@/modules/admin/superadmin";
import { previewSuperadminAction, setSuperadminAction } from "./actions";

/** Tornar alguém SuperAdmin (ou voltar atrás), mostrando antes o que muda. */
export function SuperadminAccess({ userId, name, isSuperadmin }: { userId: string; name: string; isSuperadmin: boolean }) {
  const [open, setOpen] = useState(false);
  const [plan, setPlan] = useState<Promotion | null>(null);
  const [loading, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const feedback = useSaveFeedback({ entity: "acesso" });

  function show() {
    setError(null);
    setPlan(null);
    setOpen(true);
    if (!isSuperadmin) start(async () => setPlan(await previewSuperadminAction(userId)));
  }

  async function confirm() {
    setError(null);
    const result = await feedback.run(() => setSuperadminAction(userId, !isSuperadmin));
    if (result.ok) setOpen(false);
    else setError("error" in result && typeof result.error === "string" ? result.error : "Não foi possível salvar.");
  }

  return (
    <>
      <Button size="sm" variant="ghost" aria-haspopup="dialog" onClick={show} aria-label={`${isSuperadmin ? "Remover" : "Tornar"} SuperAdmin: ${name}`}>
        {isSuperadmin ? <ShieldOff size={14} aria-hidden /> : <ShieldCheck size={14} aria-hidden />}
        {isSuperadmin ? "Remover SuperAdmin" : "Tornar SuperAdmin"}
      </Button>
      {open && (
        <Modal open onClose={() => setOpen(false)} title={isSuperadmin ? "Remover SuperAdmin" : "Tornar SuperAdmin"} description={name}>
          <div className="space-y-4 text-left text-sm text-white/85">
            {isSuperadmin ? (
              <p>A pessoa perde o painel da Mavellium e continua como Dono da conta em que está. As sessões abertas dela caem.</p>
            ) : loading || !plan ? (
              <p role="status" className="text-white/60">Conferindo…</p>
            ) : !plan.ok ? (
              <p>{plan.error}</p>
            ) : (
              <>
                <p><strong className="text-white">Passa a ver e alterar todos os clientes</strong>, inclusive planos, senhas e exclusão de contas. Dê esse acesso só a gente da Mavellium.</p>
                {plan.move && <p>O login sai da conta {plan.tenantName} e vai para a sua. Na ficha de {plan.tenantName}, a pessoa continua cadastrada, sem login.</p>}
                {plan.turnsInternal && <p>É a única pessoa de {plan.tenantName}: <strong className="text-white">essa conta passa a ser tratada como interna</strong> e sai da comparação de clientes. Se for um cliente de verdade, não confirme.</p>}
                <p className="text-white/60">A pessoa precisa entrar de novo.</p>
              </>
            )}
            <FormFeedback error={error} />
            <div className="flex justify-end gap-2 border-t border-white/10 pt-4">
              <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancelar</Button>
              {(isSuperadmin || plan?.ok) && (
                <Button type="button" size="sm" variant="destructive" loading={feedback.saving} onClick={() => void confirm()}>
                  {isSuperadmin ? "Remover acesso" : "Dar acesso total"}
                </Button>
              )}
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
