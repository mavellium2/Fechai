import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { BirthdayResultsCard } from "@/app/(dashboard)/relatorios/BirthdayResultsCard";
import { formatBRL } from "@/lib/format";

const counts = { sent: 10, replied: 5, booked: 2, attended: 0, days: 7 };

it("exibe o retorno estimado, a janela e o funil com presença zero", () => {
  const html = renderToStaticMarkup(createElement(BirthdayResultsCard, {
    results: { ...counts, returnCents: 24000 }, valuePerLeadCents: 12000,
  }));
  expect(html).toContain(formatBRL(24000));
  expect(html).toContain(`2 agendamentos × ${formatBRL(12000)}`);
  expect(html).toContain("até 7 dias");
  expect(html).toContain("Comparecimentos: 0");
  expect(html).toContain("width:0%");
});

it("mantém o funil sem inventar receita quando falta o valor por lead", () => {
  const html = renderToStaticMarkup(createElement(BirthdayResultsCard, {
    results: { ...counts, returnCents: null }, valuePerLeadCents: null,
  }));
  expect(html).toContain("Defina o valor do lead");
  expect(html).toContain("Agendamentos: 2");
  expect(html).not.toContain("R$");
});

it("explica quando não há envios no período", () => {
  const html = renderToStaticMarkup(createElement(BirthdayResultsCard, {
    results: { sent: 0, replied: 0, booked: 0, attended: 0, days: 7, returnCents: 0 }, valuePerLeadCents: 12000,
  }));
  expect(html).toContain("Nenhuma mensagem de aniversário enviada neste período.");
  expect(html).not.toContain('role="img"');
});
