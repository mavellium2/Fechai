import type { Rotulo } from "../../../(marketing)/_components/blocos/recursos";
import { COLUNAS as ETAPAS } from "../../../(marketing)/_home/crm/pessoas";
import { CHAVES, SEGMENTOS } from "../../../(marketing)/_home/jornada/segmentos";

/** O que os blocos trazem impresso. Tudo é escrito uma vez, quando o painel abre. */

export const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const PESSOAS = ["Bento", "Nina", "Gil", "Téo", "Ana", "Rui", "Iara", "Davi", "Sara", ...CHAVES.map((chave) => SEGMENTOS[chave].contato)];

const letra = (peso: number, tamanho: number) => `${peso} ${tamanho}px ${getComputedStyle(document.body).fontFamily}`;

/** Um texto no meio da face. `tamanho` é em alturas dela. */
const noMeio =
  (texto: string, tamanho: number, peso = 700): Rotulo =>
  (tinta, altura) => {
    tinta.font = letra(peso, altura * tamanho);
    tinta.textAlign = "center";
    tinta.textBaseline = "middle";
    tinta.fillText(texto, 0, altura * 0.03);
  };

/** Um cartão do quadro: a inicial em um círculo, o nome e um traço no lugar dos detalhes. */
const cartao =
  (nome: string): Rotulo =>
  (tinta, altura) => {
    const um = (medida: number) => medida * altura;
    tinta.globalAlpha = 0.3;
    tinta.beginPath();
    tinta.arc(um(-1), 0, um(0.27), 0, 2 * Math.PI);
    tinta.fill();
    tinta.globalAlpha = 0.5;
    tinta.beginPath();
    tinta.roundRect(um(-0.58), um(0.16), um(1.1), um(0.09), um(0.045));
    tinta.fill();
    tinta.globalAlpha = 1;
    tinta.textBaseline = "middle";
    tinta.font = letra(700, um(0.3));
    tinta.textAlign = "center";
    tinta.fillText(nome[0], um(-1), um(0.02));
    tinta.font = letra(700, um(0.36));
    tinta.textAlign = "left";
    tinta.fillText(nome, um(-0.6), um(-0.13));
  };

/** O crachá de quem atende: o nome vazado em uma etiqueta branca. */
const cracha =
  (nome: string): Rotulo =>
  (tinta, altura) => {
    const um = (medida: number) => medida * altura;
    tinta.font = letra(700, um(0.2));
    const largura = tinta.measureText(nome).width + um(0.26);
    tinta.beginPath();
    tinta.roundRect(-largura / 2, um(0.02), largura, um(0.32), um(0.08));
    tinta.fill();
    tinta.textAlign = "center";
    tinta.textBaseline = "middle";
    tinta.fillStyle = "#000";
    tinta.fillText(nome, 0, um(0.19));
  };

const rosto: Rotulo = (tinta, altura) => {
  const um = (medida: number) => medida * altura;
  for (const x of [-0.17, 0.17]) {
    tinta.beginPath();
    tinta.roundRect(um(x - 0.045), um(-0.16), um(0.09), um(0.2), um(0.045));
    tinta.fill();
  }
  tinta.lineWidth = um(0.06);
  tinta.lineCap = "round";
  tinta.beginPath();
  tinta.arc(0, um(0.1), um(0.12), 0.15 * Math.PI, 0.85 * Math.PI);
  tinta.stroke();
};

/** Os dois riscos de mensagem entregue. */
const entregue: Rotulo = (tinta, altura) => {
  tinta.lineWidth = altura * 0.075;
  tinta.lineCap = tinta.lineJoin = "round";
  for (const x of [-0.1, 0.1]) {
    tinta.beginPath();
    tinta.moveTo((x - 0.17) * altura, 0.02 * altura);
    tinta.lineTo((x - 0.05) * altura, 0.14 * altura);
    tinta.lineTo((x + 0.17) * altura, -0.14 * altura);
    tinta.stroke();
  }
};

const FOLHA: [nome: string | number, rotulo: Rotulo][] = [
  ...Array.from({ length: 31 }, (_, i): [number, Rotulo] => [i + 1, noMeio(String(i + 1), 0.46)]),
  ...SEMANA.map((dia): [string, Rotulo] => [dia, noMeio(dia, 0.56, 600)]),
  ...ETAPAS.map((etapa): [string, Rotulo] => [etapa, noMeio(etapa, 0.42, 600)]),
  ...PESSOAS.map((nome): [string, Rotulo] => [nome, cartao(nome)]),
  ...CHAVES.map((chave): [string, Rotulo] => [SEGMENTOS[chave].atendente, cracha(SEGMENTOS[chave].atendente)]),
  ["rosto", rosto],
  ["entregue", entregue],
];

export const IMPRESSOS: readonly Rotulo[] = FOLHA.map(([, rotulo]) => rotulo);
const POSICOES = new Map(FOLHA.map(([nome], i) => [nome, i + 1]));

/** A posição na folha, a partir de 1. Zero quando não há nada com esse nome. */
export const rotuloDe = (nome: string | number) => POSICOES.get(nome) ?? 0;
