import type { Metadata } from "next";
import { BreadcrumbJsonLd, FaqJsonLd } from "@/components/seo/JsonLd";
import { SITE_NAME } from "@/lib/seo";
import { Faq } from "../_components/Faq";
import { PassosFilmados } from "../_components/filmes/PassosFilmados";
import { Deixas } from "./_components/Deixas";
import { Final } from "./_components/Final";
import { Ganhos } from "./_components/Ganhos";
import { Hero } from "./_components/Hero";
import { FILMES_AFILIADO, PASSOS_AFILIADO, PERGUNTAS_AFILIADOS, RESUMO } from "./conteudo";

const description = `${RESUMO} Entrar é grátis e não há meta mínima.`;
const cartao = { title: `Programa de afiliados do ${SITE_NAME}`, description };

export const metadata: Metadata = {
  title: "Programa de afiliados",
  description,
  alternates: { canonical: "/afiliados" },
  openGraph: { ...cartao, type: "website", locale: "pt_BR", siteName: SITE_NAME, url: "/afiliados" },
  twitter: { ...cartao, card: "summary_large_image" },
};

/** Uma indicação, doze meses, quantos clientes. Ver docs/plataforma/afiliados/telas.md. */
export default function AfiliadosPage() {
  return (
    <>
      <FaqJsonLd items={PERGUNTAS_AFILIADOS} path="/afiliados" />
      <BreadcrumbJsonLd
        items={[
          { name: "Início", path: "/" },
          { name: "Programa de afiliados", path: "/afiliados" },
        ]}
      />
      <Hero />
      <Ganhos />
      <PassosFilmados
        id="como-funciona"
        titulo={"Você indica. O\u00a0painel faz a conta."}
        passos={PASSOS_AFILIADO}
        filmes={FILMES_AFILIADO}
        legenda="Gravado no painel do fechai, com indicações fictícias."
      />
      <Deixas />
      <Faq perguntas={PERGUNTAS_AFILIADOS} />
      <Final />
    </>
  );
}
