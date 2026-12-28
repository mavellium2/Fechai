/**
 * Refaz as imagens paradas das cenas 3D do site público com os mesmos shaders que
 * desenham as animações. Rode depois de mudar a forma, a luz ou as cores delas:
 *
 *   npx tsx scripts/landing-imagens.ts            # todas
 *   npx tsx scripts/landing-imagens.ts escada     # só as que começam com "escada"
 *
 * Usa o Google Chrome instalado e grava em public/landing/. As poses ficam em
 * `scripts/lib/landing-fotos.ts`.
 */
import { writeFile } from "node:fs/promises";
import { build } from "esbuild";
import { chromium } from "playwright-core";
import type { Foto } from "./lib/landing-fotos";

type Imagem = Omit<Foto, "tipo"> & { arquivo: string };

/** O sinal da página inicial sempre é desenhado neste tamanho. */
const SINAL = 960;

const IMAGENS: Imagem[] = [
  { arquivo: "sinal-pontos.webp", pose: "digitando", largura: SINAL, altura: SINAL, escala: 1 },
  { arquivo: "sinal-check.webp", pose: "check", largura: SINAL, altura: SINAL, escala: 1 },
  // As imagens de compartilhamento são PNG: o gerador delas não lê WebP.
  { arquivo: "sinal-check.png", pose: "check", largura: 560, altura: 560, escala: SINAL / 560 },
  { arquivo: "escada-inicio.webp", pose: "escadaNoInicio", largura: 1630, altura: 1000, escala: 2 },
  { arquivo: "escada-inicio-m.webp", pose: "escadaNoInicio", largura: 800, altura: 800, escala: 2 },
  { arquivo: "escada-pronta.webp", pose: "escadaPronta", largura: 1630, altura: 1000, escala: 2 },
  { arquivo: "escada-pronta-m.webp", pose: "escadaPronta", largura: 800, altura: 800, escala: 2 },
  { arquivo: "escada-pronta.png", pose: "escadaPronta", largura: 1200, altura: 630, escala: 2 },
  { arquivo: "carteira.webp", pose: "carteira", largura: 1200, altura: 800, escala: 2 },
  { arquivo: "bloco.webp", pose: "umBloco", largura: 960, altura: 600, escala: 2 },
];

async function main(comeco = "") {
  const pacote = await build({
    entryPoints: ["scripts/lib/landing-fotos.ts"],
    bundle: true,
    write: false,
    format: "iife",
  });
  const navegador = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const pagina = await navegador.newPage();
    await pagina.addScriptTag({ content: pacote.outputFiles[0].text });
    for (const { arquivo, ...pose } of IMAGENS.filter((imagem) => imagem.arquivo.startsWith(comeco))) {
      const tipo = `image/${arquivo.split(".").pop()}`;
      const base64 = await pagina.evaluate((pedido) => window.foto(pedido), { ...pose, tipo });
      const imagem = Buffer.from(base64, "base64");
      await writeFile(`public/landing/${arquivo}`, imagem);
      console.log(`${arquivo}: ${Math.round(imagem.length / 1024)} KB`);
    }
  } finally {
    await navegador.close();
  }
}

main(process.argv[2]).catch((erro) => {
  console.error(erro);
  process.exit(1);
});
