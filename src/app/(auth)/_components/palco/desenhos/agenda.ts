import { rotuloDe, SEMANA } from "../impressos";
import { monta, UMA_LINHA, type Desenho } from "./base";

const [LARGURA, COLUNA, LINHA] = [1.34, 1.44, 0.98];

/**
 * O mês de amanhã, com os dias de verdade. O que passou fica escuro, hoje tem luz e, marcado o
 * horário, amanhã sai da parede em coral. `hoje` vem no formato "2026-12-28".
 */
export function doMes(hoje: string, marcado: boolean): Desenho {
  const [ano, mes, dia] = hoje.split("-").map(Number);
  const amanha = new Date(ano, mes - 1, dia + 1);
  const primeiro = new Date(amanha.getFullYear(), amanha.getMonth(), 1).getDay();
  const ultimo = new Date(amanha.getFullYear(), amanha.getMonth() + 1, 0).getDate();
  const semanas = Math.ceil((primeiro + ultimo) / 7);
  const xDa = (coluna: number) => (coluna - 3) * COLUNA;

  const cabecalho = SEMANA.map((nome, coluna) => ({
    x: xDa(coluna),
    y: semanas * LINHA,
    largura: LARGURA,
    altura: 0.46,
    fundo: 0.5,
    clarao: -0.6,
    rotulo: rotuloDe(nome),
  }));
  const dias = Array.from({ length: ultimo }, (_, i) => {
    const casa = primeiro + i;
    // 0 é amanhã, −1 é hoje.
    const falta = i + 1 - amanha.getDate();
    const vez = marcado && falta === 0;
    return {
      x: xDa(casa % 7),
      y: (semanas - 1 - Math.floor(casa / 7)) * LINHA,
      z: vez ? 0.55 : 0,
      largura: LARGURA,
      fundo: 0.6,
      coral: vez ? 1 : 0,
      clarao: falta < -1 ? -0.55 : falta === -1 ? 0.35 : 0,
      rotulo: rotuloDe(i + 1),
    };
  });
  return monta([...cabecalho, ...dias], {
    alto: UMA_LINHA,
    // Já conta com o dia que vai sair da parede: a câmera não se mexe quando ele sai.
    caixa: { min: [xDa(0) - LARGURA / 2, 0, -0.3], max: [xDa(6) + LARGURA / 2, semanas * LINHA + 0.46, 0.85] },
  });
}
