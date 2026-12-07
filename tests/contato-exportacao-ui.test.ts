import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PrivacyExportForm } from "@/app/(dashboard)/contatos/[id]/PrivacyExportForm";

describe("confirmação da exportação na ficha de Contatos", () => {
  it("exige uma escolha manual do tipo de verificação antes do POST", () => {
    const html = renderToStaticMarkup(createElement(PrivacyExportForm, { contactId: "contato-teste" }));
    const options = html.match(/<input[^>]*>/g) ?? [];

    expect(html).toContain('method="post"');
    expect(html).toContain('action="/api/contatos/contato-teste/privacidade/exportar"');
    expect(options).toHaveLength(2);
    expect(options[0]).toContain('value="titular"');
    expect(options[1]).toContain('value="representante"');
    for (const option of options) {
      expect(option).toContain('name="identityVerification"');
      expect(option).toContain('required=""');
      expect(option).not.toContain("checked");
    }
    expect(html).toContain("antes da entrega");
    expect(html).toContain("canal seguro");
  });

  it("mostra um erro de exportação recuperável na seção", () => {
    const html = renderToStaticMarkup(createElement(PrivacyExportForm, { contactId: "contato-teste", error: "indisponivel" }));

    expect(html).toContain('role="alert"');
    expect(html).toContain("A exportação está indisponível.");
  });
});
