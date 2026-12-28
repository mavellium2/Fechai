import { commissionOf, DEFAULT_COMMISSION_BPS, tierFor } from "@/modules/affiliates/config";
import { CAMPOS, comImpulso, entre, escreve, filma, LADO, limita, type Quadro, type Vista } from "../../_components/blocos/blocos";
import { naTela, type Camera } from "../../_components/blocos/camera";

/** A simulação do topo da página: um cliente novo por mês, sem ninguém cancelar. */
export const MESES = 12;
const MAXIMO_DE_BLOCOS = (MESES * (MESES + 1)) / 2;

export function mesDaSimulacao(mes: number, precoCents: number) {
  const { bps } = tierFor(mes);
  return { clientes: mes, bps, centavos: commissionOf(precoCents, bps) * mes };
}

/** Altura de um bloco na comissão de entrada. Dobrou a comissão, dobra a altura. */
const ALTURA = 0.36;
const alturaNoMes = (mes: number) => (ALTURA * tierFor(mes).bps) / DEFAULT_COMMISSION_BPS;
/** Mês em que a comissão muda: o único em que os blocos crescem no lugar. */
const mudaNo = (mes: number) => mes > 1 && tierFor(mes).bps !== tierFor(mes - 1).bps;

/** Segundos de cada gesto, contados do começo do mês. `cresce: 0` = a comissão não muda. */
type Compasso = { repete: number; cai: number; pousa: number; cresce: number; dura: number };
const DEVAGAR: Compasso = { repete: 0.55, cai: 0.3, pousa: 0.68, cresce: 0, dura: 0.95 };
const DEPRESSA: Compasso = { repete: 0.3, cai: 0.12, pousa: 0.38, cresce: 0, dura: 0.42 };
const CRESCE_S = 0.75;

/** Os primeiros meses explicam, por isso vão devagar. Depois da mudança, a conta já foi entendida. */
function compassoDo(mes: number): Compasso {
  if (mudaNo(mes)) return { ...DEVAGAR, cresce: 0.85, dura: 0.85 + CRESCE_S + 0.35 };
  return tierFor(mes).bps === DEFAULT_COMMISSION_BPS ? DEVAGAR : DEPRESSA;
}

const COMPASSOS = Array.from({ length: MESES }, (_, i) => compassoDo(i + 1));
const INICIOS = COMPASSOS.map((_, i) => COMPASSOS.slice(0, i).reduce((soma, { dura }) => soma + dura, 0));
const CONSTRUIDA_S = INICIOS[MESES - 1] + DEPRESSA.dura;
/** No fim, uma luz percorre a primeira indicação, do mês 1 ao 12. */
const PERCORRE_S = 1.1;
export const DURACAO_S = CONSTRUIDA_S + PERCORRE_S + 0.5;
/** A animação parte do primeiro bloco já no chão: é a imagem que vem pronta do servidor. */
export const PARTIDA_S = DEVAGAR.dura;

/** O último mês cujo cliente novo já pousou. */
export function mesEm(segundos: number) {
  let mes = 1;
  while (mes < MESES && segundos >= INICIOS[mes] + COMPASSOS[mes].pousa) mes++;
  return mes;
}

/** Quantas colunas a câmera precisa mostrar, sem degraus: ela abre um pouco antes de a coluna chegar. */
function mesDaCamera(segundos: number) {
  const mesesEm = (t: number) =>
    INICIOS.reduce((soma, inicio, i) => soma + limita((t - inicio) / (COMPASSOS[i].repete * 1.3)), 0);
  let soma = 0;
  for (let i = -5; i <= 5; i++) soma += mesesEm(segundos + 0.65 + i * 0.12);
  return soma / 11;
}

/** Altura da coluna em um mês qualquer, inclusive entre dois. */
function topoEm(mes: number) {
  const antes = Math.max(1, Math.floor(mes));
  const depois = Math.min(MESES, antes + 1);
  return entre(alturaNoMes(antes) * antes, alturaNoMes(depois) * depois, limita(mes - antes));
}

/** Largura dividida pela altura do palco: no computador, ao lado do texto; no celular, embaixo dele. */
export const DEITADA = 1.63;
export const EM_PE = 1;

/** Começa perto do primeiro bloco e abre com a escada. Deitada, deixa a esquerda livre para o texto. */
function vistaDaEscada(segundos: number, proporcao: number): Vista {
  const deitada = proporcao > 1.3;
  const mes = mesDaCamera(segundos);
  const meio = LADO / 2;
  return {
    caixa: {
      min: [1 - meio, 0, -meio],
      max: [Math.max(mes, deitada ? 3.2 : 2.6) + meio, Math.max(topoEm(mes), 1.5), meio],
    },
    olhar: { guinada: 0.42, arfagem: 0.2, distancia: 3.2 },
    moldura: deitada
      ? { x0: 0.45, y0: 0.17, x1: 0.93, y1: 0.86, sobraX: 1, sobraY: 1 }
      : { x0: 0.04, y0: 0.2, x1: 0.95, y1: 0.84, sobraX: 0.5, sobraY: 1 },
  };
}

type Gesto = { mes: number; t: number; percorre: number; compasso: Compasso };

/** Um bloco da coluna: `i` conta de baixo para cima, e o último é o cliente novo do mês. */
function blocoEm({ mes, t, percorre, compasso }: Gesto, i: number, y: number) {
  const { repete, cai, pousa, cresce } = compasso;
  const novo = i === mes - 1;
  const queda = limita((t - cai) / (pousa - cai));
  const onda = t - cresce - i * 0.06;
  const inteira = entre(alturaNoMes(cresce ? mes - 1 : mes), alturaNoMes(mes), comImpulso(onda / (CRESCE_S - 0.3)));
  const amassa = novo ? Math.sin(limita((t - pousa) / 0.22) * Math.PI) * 0.16 : 0;
  return {
    inteira,
    chegou: !novo || queda > 0,
    x: novo ? mes : mes - 1 + comImpulso(t / repete),
    y: y + (novo ? (1 - queda ** 2) * 2.4 : 0),
    altura: inteira * (1 - amassa),
    coral: i === 0 ? 1 : 0,
    clarao: Math.max(
      cresce ? Math.sin(limita(onda / CRESCE_S) * Math.PI) * 0.5 : 0,
      i === 0 ? Math.sin(percorre * Math.PI) : 0,
    ),
  };
}

const folha = () => new Float32Array(MAXIMO_DE_BLOCOS * CAMPOS);

/** A luz coral sai da fileira da primeira indicação, do mês 1 ao mês de agora. */
function brasaAte(meses: number) {
  const comprimento = Math.max(1, meses) - 1;
  return [1 + comprimento / 2, 0, (comprimento + LADO) / 2, LADO / 2] as const;
}

/**
 * A escada em um instante. Cada mês repete o anterior, e o cliente novo cai em cima: é
 * por isso que a primeira indicação atravessa a base inteira.
 */
export function escadaEm(segundos: number, blocos: Float32Array = folha()): Quadro {
  let total = 0;
  let meses = 0;
  for (let mes = 1; mes <= MESES; mes++) {
    const t = segundos - INICIOS[mes - 1];
    if (t <= 0) break;
    const compasso = COMPASSOS[mes - 1];
    const percorre = limita((segundos - CONSTRUIDA_S - ((mes - 1) / MESES) * PERCORRE_S) / 0.5);
    meses = mes - 1 + limita(t / compasso.pousa);
    let y = 0;
    for (let i = 0; i < mes; i++) {
      const bloco = blocoEm({ mes, t, percorre, compasso }, i, y);
      if (bloco.chegou) escreve(blocos, total++, { ...bloco, z: 0 });
      y += bloco.inteira;
    }
  }
  return { blocos, total, meses, brasa: brasaAte(meses), vista: (proporcao) => vistaDaEscada(segundos, proporcao) };
}

/** Onde fica escrito o valor do mês: acima da quina de trás da coluna da vez, em frações do palco. */
export const lugarDoValor = (camera: Camera, meses: number) => naTela(camera, [meses, topoEm(meses), -LADO / 2]);

/** O mesmo lugar sem canvas, para o HTML já sair do servidor com o texto na posição certa. */
export function lugarParado(segundos: number, proporcao: number) {
  const quadro = escadaEm(segundos);
  return lugarDoValor(filma(quadro.vista(proporcao), proporcao), quadro.meses);
}

/** O fim da página volta ao começo da escada: um bloco só, o da primeira indicação. */
export function primeiroBlocoEm(segundos: number, blocos: Float32Array = folha()): Quadro {
  const quadro = escadaEm(Math.min(segundos, PARTIDA_S), blocos);
  const meio = LADO / 2;
  return {
    ...quadro,
    meses: 0,
    vista: () => ({
      caixa: { min: [1 - meio, 0, -meio], max: [1 + meio, ALTURA, meio] },
      olhar: { guinada: 0.62, arfagem: 0.34, distancia: 4 },
      moldura: { x0: 0.28, y0: 0.4, x1: 0.72, y1: 0.72 },
    }),
  };
}
