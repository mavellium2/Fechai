"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireBroadcastAccess } from "@/modules/broadcasts/access";
import { getBroadcastConnection } from "@/modules/broadcasts/connection";
import { inspectBroadcastFile, parseBroadcastFile, parseBroadcastRows, type ColumnMapping, type ImportResult } from "@/modules/broadcasts/import";
import { listRows, namelessValues, validateListInput, type ListContact, type NamelessMode, type VariableSource } from "@/modules/broadcasts/contacts";
import { searchBroadcastContacts, type LeadStatusFilter } from "@/modules/broadcasts/contact-search";
import { type BroadcastTemplate } from "@/modules/whatsapp/template";
import ExcelJS from "exceljs";
import { broadcastPhoneVariants } from "@/modules/whatsapp/phone";
import { recentlyContacted } from "@/modules/broadcasts/recent";
import { isMediaFormat, type CampaignMedia } from "@/modules/whatsapp/template-media";
import { checkBroadcastMedia, storeBroadcastMedia } from "@/modules/broadcasts/media-storage";

/**
 * Guarda o arquivo do topo ("o mesmo para todos") assim que é escolhido. A
 * tela devolve o resultado ao preparar o rascunho, e o servidor confere que o
 * link é desta conta (`checkBroadcastMedia`).
 */
export async function uploadBroadcastMedia(form: FormData) {
  const tenantId = await requireBroadcastAccess();
  const file = form.get("file");
  const format = form.get("format");
  if (!(file instanceof File) || !isMediaFormat(format))
    return { ok: false as const, error: "Escolha o arquivo." };
  try {
    return await storeBroadcastMedia(tenantId, format, file);
  } catch {
    return { ok: false as const, error: "Não foi possível guardar o arquivo agora. Tente de novo." };
  }
}

/** O mesmo arquivo copiado em cada contato (modo "o mesmo para todos"). */
function withMedia(parsed: ImportResult, media: CampaignMedia | null): ImportResult {
  if (media?.mode !== "file") return parsed;
  return {
    ...parsed,
    recipients: parsed.recipients.map((r) => ({
      ...r,
      mediaUrl: media.url,
      mediaFilename: media.filename,
    })),
  };
}

export async function loadBroadcastTemplates() {
  const tenantId = await requireBroadcastAccess();
  const connection = await getBroadcastConnection(tenantId);
  if (!connection)
    return {
      ok: false as const,
      error:
        "Conecte a API oficial da Meta em Integrações para preparar disparos.",
    };
  try {
    return {
      ok: true as const,
      templates: await connection.provider.listBroadcastTemplates({ media: true }),
    };
  } catch (error) {
    return {
      ok: false as const,
      error:
        error instanceof Error
          ? error.message
          : "Não foi possível carregar os templates.",
    };
  }
}

export async function prepareBroadcast(form: FormData) {
  const tenantId = await requireBroadcastAccess();
  const name = String(form.get("name") ?? "").trim();
  const templateId = String(form.get("templateId") ?? "");
  const file = form.get("file");
  const draftId = String(form.get("draftId") ?? "") || undefined;
  if (!name || name.length > 100)
    return {
      ok: false as const,
      error: "Dê um nome ao disparo (até 100 caracteres).",
    };
  if (!(file instanceof File))
    return { ok: false as const, error: "Selecione um arquivo Excel ou JSON." };
  const connection = await getBroadcastConnection(tenantId);
  if (!connection)
    return {
      ok: false as const,
      error: "Conecte a API oficial da Meta em Integrações.",
    };
  let template: BroadcastTemplate | undefined;
  let parsed: Awaited<ReturnType<typeof parseBroadcastFile>>;
  let media: CampaignMedia | null = null;
  try {
    template = (await connection.provider.listBroadcastTemplates({ media: true })).find(
      (t) => t.id === templateId,
    );
    if (!template)
      return {
        ok: false as const,
        error: "Selecione um template aprovado e compatível. Atualize a lista.",
      };
    const rawMapping = form.get("mapping");
    const mapping = rawMapping ? (JSON.parse(String(rawMapping)) as ColumnMapping) : undefined;
    if (template.mediaFormat) {
      const rawMedia = form.get("media");
      const checked = checkBroadcastMedia(
        tenantId,
        template.mediaFormat,
        rawMedia ? JSON.parse(String(rawMedia)) : null,
        { column: typeof mapping?.media === "string" ? mapping.media.trim() : undefined },
      );
      if (!checked.ok) return { ok: false as const, error: checked.error };
      media = checked.media;
    }
    // A coluna do link só vale no modo "link por contato".
    if (mapping && media?.mode !== "column") delete mapping.media;
    parsed = withMedia(await parseBroadcastFile(file, template, mapping), media);
  } catch (error) {
    return {
      ok: false as const,
      error:
        error instanceof Error
          ? error.message
          : "Não foi possível ler o arquivo.",
    };
  }
  return saveDraft(
    tenantId, name, connection.phoneNumberId, template, parsed, draftId, null, 0, media,
    await ownCampaignId(tenantId, form.get("campaignId")),
  );
}

/**
 * Rascunho a partir do resultado validado — o mesmo para arquivo e lista.
 * Com `draftId`, atualiza o mesmo rascunho (voltar e ajustar não cria outro);
 * os testes já enviados ficam, porque são mensagens reais.
 */
/**
 * A campanha (`Campaign`) a que o disparo nasce ligado, vinda de
 * "Novo disparo para esta campanha". Só vale campanha DESTA conta e não
 * arquivada; qualquer outra coisa vira "sem campanha", nunca erro.
 */
async function ownCampaignId(tenantId: string, raw: unknown): Promise<string | null> {
  if (typeof raw !== "string" || !raw || raw.length > 64) return null;
  const campaign = await prisma.campaign.findFirst({ where: { id: raw, tenantId, archivedAt: null }, select: { id: true } });
  return campaign?.id ?? null;
}

async function saveDraft(
  tenantId: string,
  name: string,
  phoneNumberId: string,
  template: BroadcastTemplate,
  parsed: ImportResult,
  draftId?: string,
  namelessTemplate: BroadcastTemplate | null = null,
  skippedNameless = 0,
  media: CampaignMedia | null = null,
  campaignId: string | null = null,
) {
  // Nunca descarta erros silenciosamente nem envia só parte de uma lista inválida.
  if (parsed.issues.length)
    return {
      ok: false as const,
      error: `Corrija ${parsed.issues.length === 1 ? "o contato inválido" : `os ${parsed.issues.length} contatos inválidos`} antes de continuar.`,
      issues: parsed.issues,
    };
  if (!parsed.recipients.length)
    return {
      ok: false as const,
      error: "Nenhum destinatário válido encontrado.",
    };
  const campaign = await prisma.$transaction(async (tx) => {
    if (draftId) {
      const updated = await tx.broadcastCampaign.updateMany({
        where: { id: draftId, tenantId, status: "draft" },
        data: {
          name,
          phoneNumberId,
          template,
          namelessTemplate: namelessTemplate ?? Prisma.DbNull,
          media: media ?? Prisma.DbNull,
          ...(campaignId ? { campaignId } : {}),
        },
      });
      if (updated.count) {
        await tx.broadcastRecipient.deleteMany({
          where: { campaignId: draftId, isTest: false },
        });
        await tx.broadcastRecipient.createMany({
          data: parsed.recipients.map((r) => ({ ...r, campaignId: draftId })),
        });
        return { id: draftId };
      }
    }
    return tx.broadcastCampaign.create({
      data: {
        tenantId,
        name,
        phoneNumberId,
        template,
        namelessTemplate: namelessTemplate ?? Prisma.DbNull,
        media: media ?? Prisma.DbNull,
        campaignId,
        recipients: { createMany: { data: parsed.recipients } },
      },
      select: { id: true },
    });
  });
  revalidatePath("/disparos");
  return {
    ok: true as const,
    id: campaign.id,
    name,
    template,
    namelessTemplate,
    skippedNameless,
    media,
    ...parsed,
    recentPhones: await recentlyContacted(
      tenantId,
      parsed.recipients.map((r) => r.phone),
      campaign.id,
    ),
  };
}

/**
 * Rascunho com contatos escolhidos na conta ou digitados. Passa pela mesma
 * validação do arquivo (`parseBroadcastRows`); o template é relido na Meta.
 */
export async function prepareBroadcastFromList(input: {
  name: string;
  templateId: string;
  draftId?: string;
  contacts: ListContact[];
  variables: VariableSource[];
  /** Quem não tem nome: outra mensagem aprovada, texto no lugar ou fica de fora. */
  nameless?: { mode: NamelessMode; templateId?: string };
  /** Arquivo do topo, quando a mensagem tem mídia (`uploadBroadcastMedia`). */
  media?: unknown;
  /** Campanha a que o disparo nasce ligado ("Novo disparo para esta campanha"). */
  campaignId?: string;
}) {
  const tenantId = await requireBroadcastAccess();
  const name = typeof input?.name === "string" ? input.name.trim() : "";
  if (!name || name.length > 100)
    return {
      ok: false as const,
      error: "Dê um nome ao disparo (até 100 caracteres).",
    };
  const connection = await getBroadcastConnection(tenantId);
  if (!connection)
    return {
      ok: false as const,
      error: "Conecte a API oficial da Meta em Integrações.",
    };
  let template: BroadcastTemplate | undefined;
  let namelessTemplate: BroadcastTemplate | null = null;
  let skipped = 0;
  let parsed: ImportResult;
  let media: CampaignMedia | null = null;
  try {
    const approved = await connection.provider.listBroadcastTemplates({ media: true });
    template = approved.find((t) => t.id === input.templateId);
    if (!template)
      return {
        ok: false as const,
        error: "Selecione um template aprovado e compatível. Atualize a lista.",
      };
    if (template.mediaFormat) {
      // Sem planilha não há coluna: só o mesmo arquivo para todos.
      const checked = checkBroadcastMedia(tenantId, template.mediaFormat, input.media);
      if (!checked.ok) return { ok: false as const, error: checked.error };
      media = checked.media;
    }
    const { contacts, variables, nameless } = validateListInput(
      input.contacts,
      input.variables,
      template.parameterCount,
      input.nameless,
    );
    const { main, nameless: namelessRows, skipped: left, issues } = listRows(
      contacts,
      variables,
      nameless.mode,
    );
    skipped = left;
    if (namelessRows.length) {
      namelessTemplate = approved.find((t) => t.id === nameless.templateId) ?? null;
      const expected = namelessValues(variables).length;
      if (!namelessTemplate)
        return {
          ok: false as const,
          error: "A mensagem para quem não tem nome não está mais aprovada. Escolha outra.",
        };
      if ((namelessTemplate.mediaFormat ?? null) !== (template.mediaFormat ?? null))
        return {
          ok: false as const,
          error: template.mediaFormat
            ? "A mensagem para quem não tem nome precisa ter o mesmo tipo de arquivo no topo."
            : "A mensagem para quem não tem nome não pode ter arquivo no topo.",
        };
      if (namelessTemplate.parameterCount !== expected)
        return {
          ok: false as const,
          error: `A mensagem para quem não tem nome precisa ter ${expected === 0 ? "nenhum espaço" : expected === 1 ? "1 espaço" : `${expected} espaços`} (os que não são o nome).`,
        };
    }
    const empty: ImportResult = { recipients: [], issues: [], duplicates: 0, total: 0 };
    const withName = main.length ? parseBroadcastRows(main, template) : empty;
    const withoutName =
      namelessRows.length && namelessTemplate
        ? parseBroadcastRows(namelessRows, namelessTemplate)
        : empty;
    // O mesmo número colado com e sem nome recebe uma vez só: vale a versão com nome.
    const taken = new Set(withName.recipients.flatMap((r) => broadcastPhoneVariants(r.phone)));
    const extra = withoutName.recipients.filter((r) => !taken.has(r.phone));
    parsed = withMedia({
      recipients: [
        ...withName.recipients,
        ...extra.map((r) => ({ ...r, variant: "nameless" as const })),
      ].sort((a, b) => a.row - b.row),
      issues: [...issues, ...withName.issues, ...withoutName.issues].sort((a, b) => a.row - b.row),
      duplicates:
        withName.duplicates + withoutName.duplicates + (withoutName.recipients.length - extra.length),
      total: contacts.length,
    }, media);
  } catch (error) {
    return {
      ok: false as const,
      error:
        error instanceof Error
          ? error.message
          : "Não foi possível preparar os contatos.",
    };
  }
  return saveDraft(
    tenantId,
    name,
    connection.phoneNumberId,
    template,
    parsed,
    typeof input.draftId === "string" ? input.draftId : undefined,
    namelessTemplate,
    skipped,
    media,
    await ownCampaignId(tenantId, input.campaignId),
  );
}

export async function listBroadcastContacts(
  q: string,
  status: LeadStatusFilter,
  page = 1,
) {
  const tenantId = await requireBroadcastAccess();
  return searchBroadcastContacts(
    tenantId,
    typeof q === "string" ? q : "",
    status,
    page,
  );
}

export async function downloadBroadcastExample(
  format: "xlsx" | "json",
  parameterCount: number,
  /** Mensagem com mídia: inclui a coluna com o link de cada contato. */
  withMediaColumn = false,
) {
  await requireBroadcastAccess();
  if (
    !Number.isInteger(parameterCount) ||
    parameterCount < 0 ||
    parameterCount > 20
  )
    throw new Error("Quantidade de variáveis inválida.");
  const row = {
    telefone: "5511987654321",
    nome: "Ana",
    ...Object.fromEntries(
      Array.from({ length: parameterCount }, (_, i) => [
        `var_${i + 1}`,
        i === 0 ? "Ana" : "Exemplo",
      ]),
    ),
    ...(withMediaColumn === true
      ? { link_arquivo: "https://seusite.com.br/arquivos/folheto.jpg" }
      : {}),
  };
  if (format === "json")
    return Buffer.from(JSON.stringify([row], null, 2)).toString("base64");
  if (format !== "xlsx") throw new Error("Formato inválido.");
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Contatos");
  sheet.addRow(Object.keys(row));
  sheet.addRow(Object.values(row));
  sheet.columns.forEach((column) => {
    column.width = 24;
    column.numFmt = "@";
  });
  sheet.getRow(1).font = { bold: true };
  return Buffer.from(await workbook.xlsx.writeBuffer()).toString("base64");
}

export async function inspectBroadcastImport(form: FormData) {
  await requireBroadcastAccess();
  const file = form.get("file");
  if (!(file instanceof File))
    return { ok: false as const, error: "Selecione um arquivo." };
  try {
    return { ok: true as const, ...(await inspectBroadcastFile(file)) };
  } catch (error) {
    return {
      ok: false as const,
      error: error instanceof Error ? error.message : "Arquivo inválido.",
    };
  }
}
