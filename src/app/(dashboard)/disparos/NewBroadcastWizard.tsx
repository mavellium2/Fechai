"use client";
import { useRef, useState } from "react";
import { useOptionalToast } from "@/components/ui/toast/toast-provider";
import { defaultVariables, type ListContact } from "@/modules/broadcasts/contacts";
import type { BroadcastTemplate } from "@/modules/whatsapp/template";
import { AudienceStep } from "./AudienceStep";
import {
  missingAudience,
  missingConfirmation,
  spreadsheetForm,
  type Issue,
  type Review,
  type Step,
} from "./broadcast-draft";
import { DisparosNav } from "./DisparosNav";
import { formatPhone } from "./labels";
import { prepareBroadcast, prepareBroadcastFromList } from "./prepare-actions";
import { ReviewStep } from "./ReviewStep";
import { ScheduleSection, SendConfirmations } from "./SendOptions";
import { TemplatePicker } from "./TemplatePicker";
import { useAudience } from "./use-audience";
import { useBroadcastReview } from "./use-broadcast-review";
import { useBroadcastTemplates } from "./use-broadcast-templates";
import { WizardFooter } from "./WizardFooter";
import { WizardStepper } from "./WizardStepper";

function defaultName() {
  const today = new Date().toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
  return `Disparo de ${today}`;
}

/** Na lista, o erro vem pelo número da linha: a tela mostra o contato. */
function labelIssues(issues: Issue[], contacts: ListContact[]): Issue[] {
  return issues.map((i) => {
    const c = contacts[i.row - 1];
    return { ...i, label: c ? [c.name, formatPhone(c.phone)].filter(Boolean).join(" · ") : undefined };
  });
}

/**
 * Novo disparo em três etapas: mensagem → para quem → revisar e enviar. Um
 * rascunho só (voltar e revisar de novo atualiza o mesmo). Escolher a mensagem
 * já avança; o rodapé fixo diz o que falta em vez de só desligar o botão.
 */
export function NewBroadcastWizard({
  displayPhone,
  defaultTestPhone,
  draft,
  initialTemplateId,
  notice,
  campaignId,
}: {
  /** Disparo criado a partir de uma campanha: nasce vinculado a ela. */
  campaignId?: string;
  displayPhone: string | null;
  defaultTestPhone: string;
  draft: Review | null;
  /** "Usar em disparo" na tela de modelos: já chega com o modelo escolhido. */
  initialTemplateId?: string;
  /** Aviso logo abaixo das abas. */
  notice?: React.ReactNode;
}) {
  const toast = useOptionalToast();
  const [step, setStep] = useState<Step>(draft ? 3 : 1);
  const [name, setName] = useState(draft?.name ?? defaultName());
  const [template, setTemplate] = useState<BroadcastTemplate | null>(draft?.template ?? null);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [preparing, setPreparing] = useState(false);
  const top = useRef<HTMLDivElement>(null);

  const sending = useBroadcastReview({ draft, defaultTestPhone, name });
  const { review, recent, schedule, acknowledge, consent } = sending;
  const library = useBroadcastTemplates({ onOpen: sending.restoreTestPhone, onLoaded: openPreset });
  const state = useAudience({ draft, template, templates: library.templates });
  const { audience, nameless } = state;

  const busy = preparing || sending.testing || sending.sending || state.mediaUploading;

  /** "Usar em disparo" na tela de modelos: a mensagem já vem escolhida. */
  function openPreset(templates: BroadcastTemplate[]) {
    const preset = initialTemplateId ? templates.find((t) => t.id === initialTemplateId) : undefined;
    if (!preset || template) return;
    setTemplate(preset);
    state.setVariables(defaultVariables(preset.parameterCount));
    setStep(2);
  }

  function go(next: Step) {
    setStep(next);
    top.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }

  /** Escolher a mensagem é a decisão da etapa 1: já segue para a 2. */
  function chooseTemplate(t: BroadcastTemplate) {
    if (t.id !== template?.id) {
      state.resetForTemplate(t);
      setTemplate(t);
    }
    go(2);
  }

  // O que falta em cada etapa — o rodapé diz isso em vez de só desligar o botão.
  function missingNow(): string[] {
    if (step === 1) return template ? [] : ["escolha a mensagem"];
    if (step === 2) return template ? missingAudience(template, audience, nameless) : [];
    return missingConfirmation({ name, schedule, recent, acknowledge, consent });
  }
  const missing = missingNow();

  function prepare(t: BroadcastTemplate) {
    if (audience.source === "file") {
      return prepareBroadcast(spreadsheetForm({ name, template: t, campaignId, draftId: review?.id, audience }));
    }
    return prepareBroadcastFromList({
      name,
      templateId: t.id,
      draftId: review?.id,
      contacts: audience.listContacts,
      variables: audience.variables,
      nameless: { mode: nameless.mode, templateId: nameless.altId },
      media: t.mediaFormat ? audience.media : null,
      campaignId,
    });
  }

  async function submitContacts() {
    if (!template) return;
    setIssues([]);
    setPreparing(true);
    const { source, listContacts: contacts } = audience;
    try {
      const r = await prepare(template);
      if (r.ok) {
        // Sem toast de sucesso: a própria etapa seguinte é o retorno.
        sending.applyReview(r);
        go(3);
        return;
      }
      const found: Issue[] = "issues" in r && Array.isArray(r.issues) ? (r.issues as Issue[]) : [];
      setIssues(source === "file" ? found : labelIssues(found, contacts));
      toast?.error(r.error);
    } catch {
      toast?.error("Não foi possível preparar a lista. Tente de novo.");
    } finally {
      setPreparing(false);
    }
  }

  const canOpen = (n: Step) => n < step || (n === 3 && review !== null);

  return (
    <div ref={top} className="scroll-mt-24 space-y-5">
      <DisparosNav actions={<WizardStepper step={step} busy={busy} canOpen={canOpen} onGo={go} />} />
      {notice}

      {step === 1 && (
        <section aria-labelledby="pick-title" className="space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 id="pick-title" className="font-display text-lg font-semibold text-white">
              Escolha a mensagem
            </h2>
            <p className="text-sm text-white/55">
              Só mensagens aprovadas pela Meta iniciam conversa.
              {displayPhone ? ` Envio por ${displayPhone}.` : ""}
            </p>
          </div>
          <TemplatePicker
            templates={library.templates}
            value={template?.id ?? ""}
            onChange={chooseTemplate}
            loading={library.loading}
            error={library.error}
            onReload={() => void library.reload()}
            disabled={busy}
          />
        </section>
      )}

      {step === 2 && template && (
        <AudienceStep
          state={state}
          template={template}
          issues={issues}
          busy={busy}
          onChangeTemplate={() => go(1)}
          onSource={(source) => {
            state.setSource(source);
            setIssues([]);
          }}
          onFile={(file) => {
            state.changeFile(file);
            setIssues([]);
          }}
        />
      )}

      {step === 3 && review && (
        <ReviewStep
          review={review}
          testPhone={sending.testPhone}
          onTestPhone={sending.setTestPhone}
          onSendTest={sending.sendTest}
          testing={sending.testing}
          disabled={busy}
        >
          <ScheduleSection
            name={name}
            onName={setName}
            schedule={schedule}
            onSchedule={sending.patchSchedule}
            total={review.recipients.length}
            busy={busy}
          />
          <SendConfirmations
            recent={recent}
            acknowledge={acknowledge}
            onAcknowledge={sending.setAcknowledge}
            consent={consent}
            onConsent={sending.setConsent}
            busy={busy}
          />
        </ReviewStep>
      )}

      <WizardFooter
        step={step}
        missing={missing}
        audience={audience}
        review={review}
        start={schedule.start}
        hasTemplate={Boolean(template)}
        busy={busy}
        preparing={preparing}
        sending={sending.sending}
        onGo={go}
        onReview={submitContacts}
        onSend={sending.confirmSend}
      />
    </div>
  );
}
