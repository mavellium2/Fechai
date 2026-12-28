import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { cartaoSocial, TAMANHO_DO_CARTAO } from "@/components/seo/cartao-social";
import { bpsToPercentLabel, DEFAULT_COMMISSION_BPS, MAX_COMMISSION_BPS } from "@/modules/affiliates/config";

export const alt = "Programa de afiliados do fechai. Indique uma vez. Receba todo mês.";
export const size = TAMANHO_DO_CARTAO;
export const contentType = "image/png";

/** A mesma escada de blocos do topo da página, já pronta. */
const escada = await readFile(join(process.cwd(), "public/landing/escada-pronta.png"), "base64");

export default function OpengraphImage() {
  return cartaoSocial({
    cena: { png: escada, largura: size.width, altura: size.height, direita: 0, topo: 0 },
    titulo: ["Indique uma vez.", "Receba todo mês."],
    texto: `De ${bpsToPercentLabel(DEFAULT_COMMISSION_BPS)} a ${bpsToPercentLabel(MAX_COMMISSION_BPS)} da mensalidade, enquanto o cliente assinar.`,
    rodape: "Programa de afiliados",
  });
}
