import { chromiumExecutablePath } from "@/lib/chromium";

const MAX_BYTES = 768 * 1024;
const MAX_RECORDS = 1500;
const sections = [
  ["contact", "Cadastro"], ["conversation", "Conversa"], ["messages", "Mensagens"],
  ["appointments", "Agendamentos"], ["satisfactionResponses", "Respostas de satisfação"],
  ["opportunities", "Oportunidades"], ["patients", "Cadastro importado"],
  ["clinicalHistory", "Consultas e orçamentos importados"], ["counts", "Resumo e pendências"],
] as const;

const labels: Record<string, string> = {
  id: "Identificador do cadastro", name: "Nome", phone: "Telefone", whatsappName: "Nome no WhatsApp",
  lastName: "Sobrenome", sex: "Sexo", birthDate: "Nascimento", zipCode: "CEP", street: "Logradouro",
  addressNumber: "Número", complement: "Complemento", neighborhood: "Bairro", city: "Cidade", state: "UF",
  originChannel: "Canal de origem", optOutAt: "Data da recusa de contato", optedOut: "Pediu para não receber contato",
  createdAt: "Criação", updatedAt: "Última atualização", closedAt: "Encerramento", lastInboundAt: "Última mensagem recebida",
  role: "Remetente", content: "Conteúdo", audioSeconds: "Duração do áudio em segundos", hasAudio: "Possui áudio",
  startsAt: "Início", endsAt: "Fim", status: "Situação", kind: "Tipo", attendance: "Comparecimento",
  confirmedAt: "Confirmação", rescheduledAt: "Reagendamento", rating: "Nota", ratedAt: "Data da nota",
  comment: "Comentário", commentAt: "Data do comentário", funnel: "Funil", valueCents: "Valor em centavos",
  openedAt: "Abertura", messages: "Mensagens", appointments: "Agendamentos",
  satisfactionResponses: "Respostas de satisfação", opportunities: "Oportunidades", appointmentsForReview: "Consultas para conferência",
  email: "E-mail", howDidMeet: "Como conheceu", title: "Descrição", professional: "Profissional", happenedAt: "Data",
  patients: "Cadastros importados", clinicalHistory: "Consultas e orçamentos importados",
  importedForReview: "Registros importados para conferência",
};

const entities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escape = (value: string) => value.replace(/[&<>"']/g, (character) => entities[character]);
const object = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};

function display(key: string, value: string | number | boolean) {
  if (typeof value === "boolean") return value ? "Sim" : "Não";
  if (key === "role" && value === "user") return "Contato";
  if (key === "role" && value === "assistant") return "Atendimento";
  return String(value);
}

function renderRecord(record: unknown) {
  const fields = Object.entries(object(record)).flatMap(([key, value]) =>
    (typeof value === "string" && value.length > 0 || typeof value === "number" || typeof value === "boolean")
      ? [`<div class="field"><span class="label">${escape(Object.hasOwn(labels, key) ? labels[key] : key)}</span><div>${escape(display(key, value))}</div></div>`] : []);
  return fields.length ? `<article>${fields.join("")}</article>` : "";
}

export class ContactPrivacyPdfLimitError extends Error {}

/** Usa a mesma seleção do JSON e só gera o documento quando a leitura conclui. */
export async function contactPrivacyPdfHtml(chunks: AsyncIterable<string>) {
  const parts: string[] = [];
  let bytes = 0;
  for await (const chunk of chunks) {
    bytes += Buffer.byteLength(chunk, "utf8");
    if (bytes > MAX_BYTES) throw new ContactPrivacyPdfLimitError("A exportação excede o limite do PDF.");
    parts.push(chunk);
  }
  const payload = object(JSON.parse(parts.join("")));
  if (payload.completed !== true) throw new Error("A leitura da exportação ficou incompleta.");
  const metadata = object(payload.metadata);
  if (sections.reduce((sum, [key]) => sum + (Array.isArray(payload[key]) ? payload[key].length : 1), 0) > MAX_RECORDS) {
    throw new ContactPrivacyPdfLimitError("A exportação excede o limite do PDF.");
  }
  const content = sections.map(([key, label]) => {
    const data = payload[key];
    const records = (Array.isArray(data) ? data : [data]).map(renderRecord).join("");
    return `<section><h2>${label}</h2>${records || "<p>Sem registros nesta seleção.</p>"}</section>`;
  }).join("");
  const date = typeof metadata.exportedAt === "string" ? escape(metadata.exportedAt) : "";

  return `<!DOCTYPE html>
<html lang="pt-BR"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Dados do contato | Fechai</title>
<style>
@page { size: A4; margin: 15mm 18mm 18mm; @bottom-center { content: "Fechai  |  Cópia de revisão  |  " counter(page) " / " counter(pages); font: 8pt Arial, sans-serif; color: #495163; } }
body { color: #172337; font: 10pt/1.45 Arial, sans-serif; }
header { border-top: 5px solid #365092; padding-top: 6mm; margin-bottom: 7mm; }
.brand { color: #365092; font-weight: 700; font-size: 10pt; letter-spacing: .12em; text-transform: uppercase; }
h1 { font-size: 25pt; margin: 2mm 0 1mm; line-height: 1.1; }
time { font-size: 9pt; color: #495163; }
.review { padding: 3mm 4mm; border-left: 3px solid #365092; background: #f1f4fa; }
h2 { margin: 7mm 0 1mm; color: #263b71; font-size: 14pt; break-after: avoid; }
article { border-top: 1px solid #d7deeb; padding: 2mm 0; break-inside: avoid; }
.field { margin-bottom: 1mm; overflow-wrap: anywhere; white-space: pre-wrap; }
.label { display: block; font-weight: 700; color: #495163; break-after: avoid; }
p { margin: 2mm 0; }
</style>
<body>
<header><div class="brand">Fechai</div><h1>Dados do contato</h1><time>${date}</time></header>
<p class="review"><strong>Cópia de revisão da clínica.</strong> Confira dados de terceiros antes da entrega. Áudios, dados externos e consultas que exigem conferência precisam de tratamento separado.</p>
${content}
</body></html>`;
}

let rendering = false;
export async function renderContactPrivacyPdf(chunks: AsyncIterable<string>): Promise<Uint8Array> {
  if (rendering) throw new Error("Já existe uma exportação em PDF neste processo.");
  rendering = true;
  try {
    const html = await contactPrivacyPdfHtml(chunks);
    const { chromium } = await import("playwright-core");
    const browser = await chromium.launch({
      executablePath: await chromiumExecutablePath(), timeout: 15_000, args: ["--no-sandbox", "--disable-dev-shm-usage"],
    });
    const timer = setTimeout(() => void browser.close().catch(() => {}), 25_000);
    try {
      const page = await browser.newPage({ javaScriptEnabled: false, serviceWorkers: "block" });
      await page.route("**/*", (route) => route.abort());
      await page.setContent(html, { waitUntil: "load", timeout: 15_000 });
      return await page.pdf({ format: "A4", preferCSSPageSize: true, printBackground: true, tagged: true });
    } finally {
      clearTimeout(timer);
      await browser.close();
    }
  } finally {
    rendering = false;
  }
}
