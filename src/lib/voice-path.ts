import { createHash } from "node:crypto";

function digest(...parts: string[]): string {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

// Mantém o recorte necessário para excluir a pasta da conta sem expor os IDs.
export function voiceTenantFolder(tenantId: string) {
  return `voz-v2/${digest("tenant", tenantId)}/`;
}

export function voiceFolder(tenantId: string, conversationId: string) {
  return voiceTenantFolder(tenantId) + digest("conversation", tenantId, conversationId) + "/";
}

/** A cópia encontra o mesmo destino depois de uma interrupção. */
export function migratedVoicePath(legacyPath: string) {
  const [, tenantId, conversationId, filename] = legacyPath.split("/");
  return voiceFolder(tenantId, conversationId) + digest("migration", legacyPath) + filename.slice(filename.lastIndexOf("."));
}
