import { useState } from "react";
import { useRouter } from "next/navigation";
import { useSaveFeedback } from "@/components/ui/toast/use-save-feedback";
import { sendBroadcastTest, startBroadcast } from "./actions";
import { dailyStartOf, type Review, type SendSchedule } from "./broadcast-draft";

const TEST_PHONE_KEY = "fechai:disparos:telefone-teste";

/** Etapa 3: o rascunho preparado, o teste, o horário, as confirmações e o envio. */
export function useBroadcastReview({ draft, defaultTestPhone, name }: { draft: Review | null; defaultTestPhone: string; name: string }) {
  const router = useRouter();
  const [review, setReview] = useState<Review | null>(draft);
  const [testPhone, setTestPhone] = useState(defaultTestPhone);
  const [schedule, setSchedule] = useState<SendSchedule>({
    start: "now", date: "", time: "", timezone: "America/Sao_Paulo", windowStart: "09:00", windowEnd: "18:00",
  });
  const [recent, setRecent] = useState<string[]>(draft?.recentPhones ?? []);
  const [acknowledge, setAcknowledge] = useState(false);
  const [consent, setConsent] = useState(false);
  const test = useSaveFeedback({ entity: "teste", action: "create" });
  const confirm = useSaveFeedback({ entity: "disparo", action: "create" });

  /** O último número de teste usado vence o do cadastro. */
  function restoreTestPhone() {
    try {
      const saved = window.localStorage.getItem(TEST_PHONE_KEY);
      if (saved) setTestPhone(saved);
    } catch {
      // Armazenamento bloqueado: fica o número do cadastro.
    }
  }

  function applyReview(r: Review) {
    setReview({
      id: r.id,
      name: r.name,
      template: r.template,
      namelessTemplate: r.namelessTemplate ?? null,
      skippedNameless: r.skippedNameless ?? 0,
      media: r.media ?? null,
      recipients: r.recipients,
      duplicates: r.duplicates,
      recentPhones: r.recentPhones,
    });
    setRecent(r.recentPhones);
    setAcknowledge(false);
  }

  async function sendTest() {
    if (!review) return;
    try {
      window.localStorage.setItem(TEST_PHONE_KEY, testPhone.trim());
    } catch {
      // Sem armazenamento, só não lembra o número.
    }
    await test.run(async () => {
      const r = await sendBroadcastTest(review.id, testPhone);
      return r.ok
        ? { ok: true, info: "Teste enviado. Confira a mensagem no seu WhatsApp." }
        : { ok: false, error: r.error ?? "Não foi possível enviar o teste." };
    });
  }

  async function confirmSend() {
    if (!review) return;
    const { start, date, time, timezone, windowEnd } = schedule;
    const result = await confirm.run(async () => {
      const r = await startBroadcast(
        review.id,
        consent,
        { timezone, windowStart: dailyStartOf(schedule), windowEnd, ...(start === "scheduled" ? { date, time } : {}) },
        acknowledge,
        name,
      );
      if (!r.ok && "recentPhones" in r && r.recentPhones) {
        setRecent(r.recentPhones);
        setAcknowledge(false);
      }
      return r;
    });
    if (result.ok) router.push(`/disparos/${review.id}`);
  }

  return {
    review, applyReview, recent, schedule, acknowledge, setAcknowledge, consent, setConsent,
    patchSchedule: (change: Partial<SendSchedule>) => setSchedule((current) => ({ ...current, ...change })),
    testPhone, setTestPhone, restoreTestPhone, sendTest, confirmSend,
    testing: test.saving, sending: confirm.saving,
  };
}
