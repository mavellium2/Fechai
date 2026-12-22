"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import { isFrameworkSignal } from "@/components/ui/toast/save-service";
import type { ActionResult } from "@/components/ui/toast/types";
import { requireCrmSession } from "@/modules/crm/access";
import { validCrmId, type CrmSearchParams } from "@/modules/crm/board-filters";
import { NICHES } from "@/modules/client-profile/niches";
import { listFunnelCards, type FunnelCard } from "@/modules/opportunities/board";
import {
  LOSS_REASON_LABELS, OPPORTUNITY_NOTE_MAX, OPPORTUNITY_TITLE_MAX, parseBRLToCents,
} from "@/modules/opportunities/labels";
import { createOpportunity, moveOpportunity, updateOpportunity, type Pause } from "@/modules/opportunities/service";
import { logProtectedFailure } from "@/lib/protected-log";

/** `moved`: a etapa mudou agora, com o necessário para a tela oferecer desfazer. */
export type FunnelMoveResult = ActionResult & { moved?: { funnel: string; column: string | null; leadId: string } };

const GONE = "Esta oportunidade não está mais disponível. Atualize o quadro.";

/** A oportunidade aparece no quadro e na ficha do contato. */
function revalidate() {
  revalidatePath("/crm");
  revalidatePath("/contatos/[id]", "page");
}

async function operator() {
  if (!(await auth())?.user) return null;
  const session = await requireCrmSession("crm:operar");
  return { tenantId: session.user.tenantId, userId: session.user.id };
}

function failure(error: unknown, text: string): ActionResult {
  if (isFrameworkSignal(error)) return { ok: false, code: "forbidden", error: "Você não tem acesso ao CRM." };
  logProtectedFailure("[funis] falha ao executar operação no quadro");
  return { ok: false, code: "server", error: `${text} Tente novamente.` };
}

const invalid = (error: string): ActionResult => ({ ok: false, code: "validation", error });
const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
const title = (form: FormData) => text(form, "title").replace(/\p{Cc}/gu, " ");

export async function moveFunnelCard(_previous: ActionResult | null, form: FormData): Promise<FunnelMoveResult> {
  try {
    const who = await operator();
    if (!who) return { ok: false, code: "auth", error: "Sua sessão expirou." };
    const opportunityId = form.get("opportunityId");
    const expectedStageId = form.get("fromStageId");
    const stageId = form.get("stageId");
    if (!validCrmId(opportunityId) || !validCrmId(expectedStageId) || !validCrmId(stageId)) return invalid("Confira o destino.");
    const reason = text(form, "lossReason");
    const pause = reason in LOSS_REASON_LABELS
      ? { reason, note: text(form, "lossNote"), nextContactOn: text(form, "nextContactOn") } as Pause
      : undefined;
    const result = await moveOpportunity({ ...who, opportunityId, expectedStageId, stageId, pause });
    if (result.status === "loss_required") return invalid(`Escolha o motivo e, se quiser, uma observação de até ${OPPORTUNITY_NOTE_MAX} caracteres.`);
    if (result.status === "date_required") return invalid("Informe a data do próximo contato, de hoje em diante.");
    revalidate();
    if (result.status === "not_found") return invalid(GONE);
    if (result.status === "conflict") return invalid("A oportunidade mudou de etapa. Confira o quadro e tente novamente.");
    if (result.status === "unchanged") return { ok: true, info: "Já está nessa etapa." };
    return { ok: true, info: "Movido.", moved: { funnel: result.funnel, column: result.toColumn, leadId: result.leadId } };
  } catch (error) {
    return failure(error, "Não foi possível mover.");
  }
}

export async function addOpportunity(_previous: ActionResult | null, form: FormData): Promise<ActionResult> {
  try {
    const who = await operator();
    if (!who) return { ok: false, code: "auth", error: "Sua sessão expirou." };
    const leadId = form.get("leadId");
    const funnelKey = form.get("funnel");
    const previous = form.get("previousOpportunityId");
    const name = title(form);
    if (!validCrmId(leadId) || !validCrmId(funnelKey)) return invalid("Escolha o funil.");
    if (!name || name.length > OPPORTUNITY_TITLE_MAX) return invalid(`Dê um título de até ${OPPORTUNITY_TITLE_MAX} caracteres.`);
    const result = await createOpportunity({ ...who, leadId, funnelKey, title: name,
      previousOpportunityId: validCrmId(previous) ? previous : undefined });
    if (result.status !== "created") return invalid("Contato ou funil indisponível.");
    revalidate();
    return { ok: true, info: "Oportunidade aberta." };
  } catch (error) {
    return failure(error, "Não foi possível abrir a oportunidade.");
  }
}

export async function editOpportunity(_previous: ActionResult | null, form: FormData): Promise<ActionResult> {
  try {
    const who = await operator();
    if (!who) return { ok: false, code: "auth", error: "Sua sessão expirou." };
    const opportunityId = form.get("opportunityId");
    const name = title(form);
    const interest = text(form, "interest");
    const value = text(form, "value");
    if (!validCrmId(opportunityId)) return invalid(GONE);
    if (!name || name.length > OPPORTUNITY_TITLE_MAX) return invalid(`Dê um título de até ${OPPORTUNITY_TITLE_MAX} caracteres.`);
    if (interest && !NICHES.odontologia.specialties.some((item) => item.value === interest)) return invalid("Escolha um interesse da lista.");
    const valueCents = value ? parseBRLToCents(value) : null;
    if (value && valueCents === null) return invalid("Informe o valor em reais, como 1.500,00.");
    // O formulário do quadro não tem o campo: sem ele, o responsável fica como está.
    const owner = form.has("ownerUserId") ? text(form, "ownerUserId") : undefined;
    if (owner && !validCrmId(owner)) return invalid("Escolha um responsável da lista.");
    const ownerUserId = owner === undefined ? undefined : owner || null;
    if (!await updateOpportunity({ tenantId: who.tenantId, opportunityId, title: name, interest: interest || null, valueCents, ownerUserId })) return invalid(GONE);
    revalidate();
    return { ok: true, info: "Oportunidade salva." };
  } catch (error) {
    return failure(error, "Não foi possível salvar.");
  }
}

export async function loadMoreFunnelCards(params: CrmSearchParams, stageId: string, cursor: string): Promise<
  { ok: true; cards: FunnelCard[]; cursor: string | null } | { ok: false; error: string }
> {
  try {
    if (!(await auth())?.user) return { ok: false, error: "Sua sessão expirou." };
    const session = await requireCrmSession("crm:ver");
    return { ok: true, ...await listFunnelCards({ tenantId: session.user.tenantId, params, stageId, cursor }) };
  } catch (error) {
    if (isFrameworkSignal(error)) return { ok: false, error: "Você não tem acesso ao CRM." };
    logProtectedFailure("[funis] falha ao carregar mais cards");
    return { ok: false, error: "Não foi possível carregar mais. Tente novamente." };
  }
}
