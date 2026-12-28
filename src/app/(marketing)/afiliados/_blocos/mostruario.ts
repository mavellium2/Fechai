import { CAMPOS, comImpulso, entre, escreve, LADO, limita, type Quadro } from "./blocos";
import { caixaDaCarteira, lugaresAMostra, MAXIMO_DE_CLIENTES, VAGAS } from "./carteira";
import type { Caixa, Ponto } from "./camera";

/** Quanto um cliente rende por mês vira a altura do bloco: o volume todo é o ganho do mês. */
const ALTURA_DE_CEM_REAIS = 1.45;
const alturaDe = (centavos: number) => 0.1 + (centavos / 10_000) * ALTURA_DE_CEM_REAIS;

export type Carteira = { clientes: number; centavosPorCliente: number };

const ENTRA_S = 0.45;
/** O último da fila não espera mais que isto, nem quando entram cem de uma vez. */
const FILA_S = 0.55;

const OLHAR = { guinada: 0.6, arfagem: 0.52, distancia: 4 };
const MOLDURA = { x0: 0.05, y0: 0.06, x1: 0.95, y1: 0.9 };

const puxa = (atual: number, alvo: number, dt: number, forca: number) => atual + (alvo - atual) * (1 - Math.exp(-dt * forca));
const puxaPonto = (a: Ponto, b: Ponto, dt: number): Ponto => [puxa(a[0], b[0], dt, 5), puxa(a[1], b[1], dt, 5), puxa(a[2], b[2], dt, 5)];
const distancia = (a: Caixa, b: Caixa) =>
  Math.max(...a.min.map((v, i) => Math.abs(v - b.min[i])), ...a.max.map((v, i) => Math.abs(v - b.max[i])));

/** Os blocos do simulador: quem entra cai do alto, quem sai encolhe, e o nível novo ergue todos. */
export function criaMostruario(inicial: Carteira) {
  // Um bloco no ar aparece junto com o lugar vazio embaixo dele: até dois por cliente.
  const blocos = new Float32Array(2 * MAXIMO_DE_CLIENTES * CAMPOS);
  /** 0 = fora, 1 = no lugar. */
  const presenca = new Float32Array(MAXIMO_DE_CLIENTES);
  const espera = new Float32Array(MAXIMO_DE_CLIENTES);
  const alturas = new Float32Array(MAXIMO_DE_CLIENTES);
  const luzes = new Float32Array(MAXIMO_DE_CLIENTES);
  let clientes = 0;
  let altura = alturaDe(inicial.centavosPorCliente);
  let lugares = lugaresAMostra(inicial.clientes);
  let caixa = caixaDaCarteira(inicial.clientes, altura);
  alturas.fill(altura);

  function muda({ clientes: novos, centavosPorCliente }: Carteira) {
    const [de, ate] = [Math.min(clientes, novos), Math.max(clientes, novos)];
    const passo = Math.min(0.03, FILA_S / Math.max(1, ate - de));
    for (let i = de; i < ate; i++) espera[i] = (novos > clientes ? i - de : ate - 1 - i) * passo;
    const subiuDeNivel = lugaresAMostra(novos) > lugaresAMostra(clientes) && clientes > 0;
    if (subiuDeNivel) luzes.fill(1, 0, novos);
    clientes = novos;
    altura = alturaDe(centavosPorCliente);
    lugares = lugaresAMostra(novos);
  }

  /** Vai direto ao fim, para quem pediu menos movimento. */
  function salta() {
    for (let i = 0; i < MAXIMO_DE_CLIENTES; i++) presenca[i] = i < clientes ? 1 : 0;
    espera.fill(0);
    alturas.fill(altura);
    luzes.fill(0);
    caixa = caixaDaCarteira(clientes, altura);
  }

  function andaBloco(i: number, dt: number) {
    const dentro = i < clientes ? 1 : 0;
    if (espera[i] > 0) espera[i] -= dt;
    else presenca[i] = limita(presenca[i] + (dentro ? dt : -dt * 1.6) / ENTRA_S);
    // A mudança de altura corre do centro para fora.
    const { x, z } = VAGAS[i];
    alturas[i] = puxa(alturas[i], altura, dt, 11 / (1 + Math.hypot(x, z) * 0.35));
    luzes[i] = Math.max(0, luzes[i] - dt * 1.7);
    return espera[i] > 0 || presenca[i] !== dentro || luzes[i] > 0 || Math.abs(alturas[i] - altura) > 0.002;
  }

  /** Escreve o lugar vazio e o bloco que está nele, e devolve quantos já foram escritos. */
  function escreveBloco(i: number, total: number) {
    const lugar = VAGAS[i];
    const p = presenca[i];
    if (p < 1 && i < lugares) escreve(blocos, total++, { ...lugar, y: 0, altura: 0.03, vaga: 1 });
    if (p <= 0) return total;
    const entrando = i < clientes;
    escreve(blocos, total, {
      ...lugar,
      y: entrando ? (1 - limita(p * 1.15) ** 2) * 1.9 : 0,
      altura: Math.max(0.03, alturas[i] * (entrando ? comImpulso(p) : p)),
      lado: LADO * (entrando ? limita(p * 3) : entre(0.6, 1, p)),
      coral: i === 0 ? 1 : 0,
      clarao: luzes[i] * 0.45,
    });
    return total + 1;
  }

  function anda(dt: number): Quadro & { segue: boolean } {
    let segue = false;
    let total = 0;
    // A câmera só chega perto depois que os últimos saíram: antes, eles ficariam fora dela.
    let emCena = clientes;
    for (let i = 0; i < MAXIMO_DE_CLIENTES; i++) {
      segue = andaBloco(i, dt) || segue;
      total = escreveBloco(i, total);
      if (presenca[i] > 0) emCena = Math.max(emCena, i + 1);
    }
    const alvo = caixaDaCarteira(emCena, altura);
    const agora = { min: puxaPonto(caixa.min, alvo.min, dt), max: puxaPonto(caixa.max, alvo.max, dt) };
    caixa = agora;
    const vista = () => ({ caixa: agora, olhar: OLHAR, moldura: MOLDURA });
    return { blocos, total, meses: 0, vista, segue: segue || distancia(agora, alvo) > 0.004 };
  }

  return { muda, salta, anda };
}
