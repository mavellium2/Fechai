import type { Metadata } from "next";
import { FaqJsonLd, HowToJsonLd } from "@/components/seo/JsonLd";
import { SITE_TITLE } from "@/lib/seo";
import { FRASE_TESTE, PASSOS, PERGUNTAS } from "./_components/content";
import { Faq } from "./_components/Faq";
import { Crm } from "./_home/crm/Crm";
import { Final } from "./_home/Final";
import { Funciona } from "./_home/funciona/Funciona";
import { Hero } from "./_home/hero/Hero";
import { Jornada } from "./_home/jornada/Jornada";
import { Planos } from "./_home/Planos";
import { Recursos } from "./_home/Recursos";

export const metadata: Metadata = {
  // `absolute` ignora o template "%s · fechai" do root layout — sem ele o
  // title da home sairia "…WhatsApp · fechai", repetindo a marca duas vezes.
  // O texto vem de SITE_TITLE (ver src/lib/seo.ts): o formato "fechai | <categoria>"
  // é requisito da verificação de branding do OAuth, não escolha estética.
  title: {
    absolute: SITE_TITLE,
  },
  description: `O fechai é um agente de IA que atende o WhatsApp do seu negócio a qualquer hora: tira dúvidas, marca na agenda e chama a equipe quando precisa. ${FRASE_TESTE}, sem cartão.`,
  alternates: { canonical: "/" },
};

/** Uma noite, uma conversa, um mês. Ver docs/plataforma/site-publico/_index.md. */
export default function LandingPage() {
  return (
    <>
      <FaqJsonLd items={PERGUNTAS} />
      <HowToJsonLd steps={PASSOS} />
      <Hero />
      <Jornada />
      <Crm />
      <Funciona />
      <Recursos />
      <Planos />
      <Faq perguntas={PERGUNTAS} />
      <Final />
    </>
  );
}
