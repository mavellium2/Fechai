import { entre, limita } from "../../../(marketing)/_components/blocos/blocos";
import { COLUNAS, type Lugar } from "./desenhos/base";

const PULO_S = 0.42;
const TREMOR_S = 0.45;

/** Sobe e volta ao zero enquanto `x` vai de 0 a 1. */
export const arco = (x: number) => Math.sin(Math.PI * limita(x));

/** O que o formulário ao lado provoca: um pulo por tecla, uma onda na espera e um tremor no erro. */
export function criaRitmo() {
  /** Uma por coluna: 0 = saindo do chão, 1 = parada. */
  const pulos = new Float32Array(COLUNAS).fill(1);
  let vez = 0;
  let onda = 0;
  let fase = 0;
  let tremor = 0;

  return {
    /** As colunas se revezam, da esquerda para a direita. */
    tecla() {
      pulos[vez] = 0;
      vez = (vez + 1) % COLUNAS;
    },
    treme() {
      tremor = 1;
    },
    /** Devolve `true` enquanto houver o que mexer. */
    anda(dt: number, esperando: boolean) {
      fase = onda > 0 ? fase + dt : 0;
      onda = entre(onda, esperando ? 1 : 0, 1 - Math.exp(-dt * 7));
      if (!esperando && onda < 0.002) onda = 0;
      tremor = Math.max(0, tremor - dt / TREMOR_S);
      for (let i = 0; i < COLUNAS; i++) pulos[i] = limita(pulos[i] + dt / PULO_S);
      return onda > 0 || tremor > 0 || pulos.some((pulo) => pulo < 1);
    },
    /** Quanto um bloco sai do lugar neste instante, e quanto ele brilha. */
    em({ coluna, linha }: Lugar) {
      const pulo = pulos[coluna];
      const crista = onda * Math.max(0, Math.sin(fase * 7 - coluna * 0.55)) ** 2;
      return {
        x: 0.22 * tremor * Math.sin(tremor * 20),
        y: 0.6 * arco(pulo * 1.4 - linha * 0.06) + 0.5 * crista,
        clarao: 0.5 * (1 - pulo) + 0.25 * crista,
      };
    },
  };
}
