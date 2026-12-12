import { describe, expect, it } from "vitest";
import { contactPrivacyPdfHtml, ContactPrivacyPdfLimitError } from "@/modules/contacts/privacy-export-pdf";

async function* json(data: unknown) {
  yield JSON.stringify(data);
}

describe("PDF da exportação individual", () => {
  it("exibe os registros autorizados e escapa todo texto livre", async () => {
    const html = await contactPrivacyPdfHtml(json({
      completed: true,
      metadata: { exportedAt: "2026-12-11T12:00:00Z" },
      contact: { name: "Vitória <script>texto</script>", phone: "00000000000", optedOut: false },
      messages: [{ role: "user", content: '<img src="https://fixture.example.test/">' }],
      appointments: [{ startsAt: "2026-12-20T15:00:00Z" }],
      satisfactionResponses: [{ rating: 5, comment: "Tudo ótimo", hasAudio: true }],
      counts: { appointmentsForReview: 2 },
    }));
    for (const expected of [
      "Vitória &lt;script&gt;texto&lt;/script&gt;", "00000000000", "2026-12-20T15:00:00Z", "Tudo ótimo",
      "Consultas para conferência", "default-src 'none'",
    ]) expect(html).toContain(expected);
    expect(html).not.toMatch(/<script|<img/);
  });

  it("recusa leituras parciais e arquivos grandes sem gerar cópia parcial", async () => {
    await expect(contactPrivacyPdfHtml(json({ completed: false }))).rejects.toThrow(/incompleta/);
    await expect(contactPrivacyPdfHtml(json({ completed: true, messages: [{ content: "a".repeat(800_000) }] })))
      .rejects.toBeInstanceOf(ContactPrivacyPdfLimitError);
    await expect(contactPrivacyPdfHtml(json({ completed: true, messages: Array.from({ length: 1501 }, () => ({ content: "texto" })) })))
      .rejects.toBeInstanceOf(ContactPrivacyPdfLimitError);
  });
});
