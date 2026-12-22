import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..");
const read = (relative: string) => readFileSync(path.join(ROOT, relative), "utf8");

describe("Liberação administrativa da API oficial da Meta", () => {
  it("nasce desabilitada para todo tenant", () => {
    const schema = read("prisma/schema.prisma");
    expect(schema).toMatch(/metaWhatsappEnabled\s+Boolean\s+@default\(false\)/);
  });

  it("não renderiza o cartão da Meta sem a liberação", () => {
    const page = read("src/app/(dashboard)/integracoes/whatsapp-oficial/page.tsx");
    const data = read("src/modules/integrations/whatsapp-page-data.ts");
    // Falha fechada: linha Meta residual não aparece nem conta como conectada.
    expect(data).toContain("metaRow: metaEnabled ?");
    expect(page).toContain("!metaEnabled ?");
    expect(page).toContain("API oficial da Meta");
  });

  it("protege cadastro e reconexão no servidor", () => {
    const actions = read("src/app/(dashboard)/integracoes/actions.ts");
    const checks = actions.match(/tenantCanUseMetaWhatsapp\(tenantId\)/g) ?? [];
    expect(checks.length).toBeGreaterThanOrEqual(2);
    expect(actions).toContain("META_WHATSAPP_NOT_ENABLED");
  });

  it("não aceita webhook de tenant sem liberação", () => {
    const route = read("src/app/api/webhooks/whatsapp/meta/[tenantId]/route.ts");
    expect(route).toContain('tenant: { metaWhatsappEnabled: true }');
  });

  it("ao desabilitar desconecta só a linha Meta, sem tocar na Evolution nem apagar segredos", () => {
    const actions = read("src/app/(admin)/tenant-access-actions.ts");
    const start = actions.indexOf("export async function setTenantMetaWhatsappEnabled");
    const end = actions.indexOf("\nexport ", start + 1);
    const body = actions.slice(start, end);

    expect(body).toContain('provider: "meta"');
    expect(body).toContain('status: "disconnected"');
    // A Evolution é outra linha: não vira "volta para Evolution" nem perde o id.
    expect(body).not.toContain('provider: "evolution"');
    expect(body).not.toContain("externalId: null");
    expect(body).not.toContain("metaAccessTokenEncrypted: null");
    expect(body).not.toContain("metaAppSecretEncrypted: null");
  });
});

describe("Evolution e Meta conectadas ao mesmo tempo", () => {
  it("guarda uma linha por provedor e por unidade da conta", () => {
    const schema = read("prisma/schema.prisma");
    const model = schema.slice(
      schema.indexOf("model WhatsappInstance {"),
      schema.indexOf("model Lead {"),
    );
    // SEG-07: uma linha por provedor em cada unidade (a principal guarda as de antes).
    expect(model).toMatch(/@@unique\(\[tenantId, provider, unitId, slot\]\)/);
    // `tenantId @unique` voltaria a impedir a segunda conexão.
    expect(model).not.toMatch(/tenantId\s+String\s+@unique/);
    expect(schema).toMatch(/whatsappInstances\s+WhatsappInstance\[\]/);
  });

  it("a conversa lembra por qual número o contato fala", () => {
    const schema = read("prisma/schema.prisma");
    const conversation = schema.slice(
      schema.indexOf("model Conversation {"),
      schema.indexOf("model Message {"),
    );
    expect(conversation).toMatch(/whatsappProvider\s+String\?/);
  });

  it("conectar a Meta não exige desconectar a Evolution (nem o contrário)", () => {
    const actions = read("src/app/(dashboard)/integracoes/actions.ts");
    expect(actions).not.toContain("Desconecte o número da Evolution");
    expect(actions).not.toContain("Selecione Evolution");
    expect(actions).not.toContain("setWhatsappProvider");
  });

  it("não sobra seletor de provedor: cada conexão tem o próprio cartão", () => {
    // Cada conexão vive na própria tela: QR em /whatsapp, API oficial em /whatsapp-oficial.
    const qr = read("src/app/(dashboard)/integracoes/whatsapp/page.tsx");
    const meta = read("src/app/(dashboard)/integracoes/whatsapp-oficial/page.tsx");
    expect(qr).not.toContain("WhatsappProviderSelector");
    expect(qr).not.toContain("<MetaWhatsappConnect");
    expect(meta).toContain("<MetaWhatsappConnect");
    expect(meta).not.toContain("<WhatsappConnect");
    expect(qr).toContain('layout="channel"');
  });
});
