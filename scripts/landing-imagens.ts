/**
 * Refaz as imagens paradas do objeto 3D da página inicial com o mesmo shader que
 * desenha a animação. Rode depois de mudar a forma, a luz ou as cores dele:
 *
 *   npx tsx scripts/landing-imagens.ts
 *
 * Usa o Google Chrome instalado e grava em public/landing/.
 */
import { writeFile } from "node:fs/promises";
import { build } from "esbuild";
import { chromium } from "playwright-core";
import type { Quadro } from "../src/app/(marketing)/_home/sinal/cena";
import { GIRO_CHECK, ZOOM } from "../src/app/(marketing)/_home/sinal/motor";

type Foto = (quadro: Quadro, lado: number, tipo: string) => Promise<string>;

const LADO = 960;
const DIGITANDO: Quadro = { morfo: 0, segundos: 0.95, giro: [0, 0], zoom: ZOOM };
const PRONTO: Quadro = { morfo: 1, segundos: 0, giro: GIRO_CHECK, zoom: ZOOM };

const IMAGENS = [
  { arquivo: "sinal-pontos.webp", quadro: DIGITANDO, lado: LADO, tipo: "image/webp" },
  { arquivo: "sinal-check.webp", quadro: PRONTO, lado: LADO, tipo: "image/webp" },
  // Imagem de compartilhamento: o gerador dela não lê WebP.
  { arquivo: "sinal-check.png", quadro: PRONTO, lado: 560, tipo: "image/png" },
];

const NO_NAVEGADOR = `
  import { criaCena } from "./src/app/(marketing)/_home/sinal/cena";
  const tela = document.createElement("canvas");
  tela.width = tela.height = ${LADO};
  const cena = criaCena(tela);
  if (!cena) throw new Error("Sem WebGL2 neste navegador.");
  window.foto = async (quadro, lado, tipo) => {
    while (cena.estado() === "compilando") await new Promise(requestAnimationFrame);
    if (cena.estado() === "falhou") throw new Error("O shader não compilou.");
    cena.desenha(quadro);
    const copia = document.createElement("canvas");
    copia.width = copia.height = lado;
    const pincel = copia.getContext("2d");
    pincel.imageSmoothingQuality = "high";
    pincel.drawImage(tela, 0, 0, lado, lado);
    return copia.toDataURL(tipo, 0.86).split(",")[1];
  };
`;

async function main() {
  const pacote = await build({
    stdin: { contents: NO_NAVEGADOR, resolveDir: process.cwd(), loader: "ts" },
    bundle: true,
    write: false,
    format: "iife",
  });
  const navegador = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const pagina = await navegador.newPage();
    await pagina.addScriptTag({ content: pacote.outputFiles[0].text });
    for (const { arquivo, quadro, lado, tipo } of IMAGENS) {
      const base64 = await pagina.evaluate(
        ([q, l, t]) => (window as unknown as { foto: Foto }).foto(q, l, t),
        [quadro, lado, tipo] as const,
      );
      const imagem = Buffer.from(base64, "base64");
      await writeFile(`public/landing/${arquivo}`, imagem);
      console.log(`${arquivo}: ${Math.round(imagem.length / 1024)} KB`);
    }
  } finally {
    await navegador.close();
  }
}

main().catch((erro) => {
  console.error(erro);
  process.exit(1);
});
