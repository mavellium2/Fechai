import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { cartaoSocial, TAMANHO_DO_CARTAO } from "@/components/seo/cartao-social";

export const alt = "fechai, agente de IA para WhatsApp. A mensagem das 21h47 já foi respondida.";
export const size = TAMANHO_DO_CARTAO;
export const contentType = "image/png";

/** O mesmo check 3D da página. */
const check = await readFile(join(process.cwd(), "public/landing/sinal-check.png"), "base64");

export default function OpengraphImage() {
  return cartaoSocial({
    cena: { png: check, largura: 560, altura: 560, direita: 24, topo: 40 },
    titulo: ["A mensagem", "das 21h47 já", "foi respondida."],
    texto: "Agente de IA que atende o WhatsApp do seu negócio a qualquer hora.",
    rodape: "Comece grátis, sem cartão",
  });
}
