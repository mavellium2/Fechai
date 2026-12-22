import { contactPhoneAliases, normalizeBrazilianPhone } from "@/modules/whatsapp/contact-phone";
import { CONTACT_NAME_MAX } from "@/modules/crm/contact-profile-shape";

/**
 * Importação de contatos por planilha. Sem banco: a leitura do arquivo
 * (`readBroadcastFile`) e a gravação (`importContacts`, em actions.ts) ficam
 * fora, então a validação roda igual na prévia e na gravação.
 */

/** Cada contato é uma transação com trava; acima disso a ação passa do tempo. */
export const MAX_CONTACT_IMPORT = 500;

export type ContactImportRow = { row: number; name: string; phone: string };
export type ContactImportPreview = {
  contacts: ContactImportRow[];
  issues: { row: number; error: string }[];
  /** Linhas ignoradas porque o mesmo número já veio antes no arquivo. */
  duplicates: number;
  total: number;
};

const NAME_HEADERS = ["nome", "name", "contato"];
const PHONE_HEADERS = ["telefone", "phone", "whatsapp", "celular", "numero"];

function cell(value: unknown): string {
  if (value == null) return "";
  if (typeof value !== "string" && typeof value !== "number") throw new Error("Use somente texto ou números nas células.");
  return String(value).trim();
}

function pick(fields: Record<string, unknown>, headers: string[]): string {
  for (const header of headers) if (header in fields) return cell(fields[header]);
  return "";
}

/** Linhas vindas de `readBroadcastFile`: cabeçalhos já sem acento e em minúsculas. */
export function parseContactRows(rows: { row: number; value: unknown }[]): ContactImportPreview {
  if (!rows.length) throw new Error("O arquivo está vazio.");
  if (rows.length > MAX_CONTACT_IMPORT) throw new Error(`O limite é de ${MAX_CONTACT_IMPORT} contatos por importação. Divida a planilha em partes.`);
  const first = rows.find((entry) => entry.value && typeof entry.value === "object" && !Array.isArray(entry.value))?.value as Record<string, unknown> | undefined;
  const columns = new Set(first ? Object.keys(first) : []);
  if (!PHONE_HEADERS.some((header) => columns.has(header)) || !NAME_HEADERS.some((header) => columns.has(header))) {
    throw new Error("A planilha precisa das colunas “nome” e “telefone” na primeira linha.");
  }

  const result: ContactImportPreview = { contacts: [], issues: [], duplicates: 0, total: rows.length };
  const seen = new Set<string>();
  for (const { row, value } of rows) {
    try {
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Linha inválida.");
      const fields = value as Record<string, unknown>;
      const rawName = pick(fields, NAME_HEADERS);
      const rawPhone = pick(fields, PHONE_HEADERS);
      // Linha em branco no fim da planilha não é erro.
      if (!rawName && !rawPhone) { result.total--; continue; }
      const name = rawName.replace(/\s+/g, " ");
      if (!name) throw new Error("Informe o nome do contato.");
      if (name.length > CONTACT_NAME_MAX) throw new Error(`Nome acima de ${CONTACT_NAME_MAX} caracteres.`);
      const phone = normalizeBrazilianPhone(rawPhone);
      if (!phone) throw new Error("Telefone inválido. Use DDD + número (ex.: 11 99999-9999).");
      const aliases = contactPhoneAliases(phone);
      if (aliases.some((alias) => seen.has(alias))) { result.duplicates++; continue; }
      aliases.forEach((alias) => seen.add(alias));
      result.contacts.push({ row, name, phone });
    } catch (error) {
      result.issues.push({ row, error: error instanceof Error ? error.message : "Linha inválida." });
    }
  }
  if (!result.total) throw new Error("O arquivo está vazio.");
  return result;
}
