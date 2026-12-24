/** Pose do objeto 3D: onde fica cada bola entre "digitando" (0) e "check" (1). */

export type Ponto = [number, number, number];

export type Pose = {
  centros: [Ponto, Ponto, Ponto];
  raios: Ponto;
  achata: Ponto;
  /** Quanto cada traço do check já foi desenhado: haste curta, depois a longa. */
  traco: [number, number];
  tubo: number;
  liga: number;
};

const PONTOS: Ponto[] = [[-1.18, 0, 0], [0, 0, 0], [1.18, 0, 0]];
const CHECK: Ponto[] = [[-1.02, -0.02, 0], [-0.3, -0.66, 0], [1.1, 0.84, 0]];

const CICLO_S = 1.15;
const ATRASO = 0.15;

const limita = (x: number) => Math.min(1, Math.max(0, x));
const entre = (a: number, b: number, t: number) => a + (b - a) * t;

function suave(x: number) {
  const k = limita(x);
  return k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2;
}

/** Passa um pouco do ponto e volta: é o que dá peso às bolas. */
function comImpulso(x: number) {
  const k = limita(x);
  return 1 + 2.4 * (k - 1) ** 3 + 1.4 * (k - 1) ** 2;
}

function pulo(i: number, segundos: number) {
  const fase = (((segundos / CICLO_S - i * ATRASO) % 1) + 1) % 1;
  const sobe = fase < 0.5 ? Math.sin(fase * 2 * Math.PI) : 0;
  const pousa = fase >= 0.5 && fase < 0.72 ? Math.sin(((fase - 0.5) / 0.22) * Math.PI) : 0;
  return { sobe, pousa };
}

export function poseEm(morfo: number, segundos: number): Pose {
  const m = limita(morfo);
  const quique = 1 - limita(m / 0.18);
  const bolas = PONTOS.map((ponto, i) => {
    const { sobe, pousa } = pulo(i, segundos);
    const atraso = i * 0.05;
    const k = comImpulso((m - 0.12 - atraso) / 0.5);
    const centro: Ponto = [
      entre(ponto[0], CHECK[i][0], k),
      entre(-0.5 + sobe * 0.46 * quique, CHECK[i][1], k),
      0,
    ];
    return {
      centro,
      raio: entre(0.44, 0.22, suave((m - 0.15 - atraso) / 0.45)),
      achata: 1 + quique * (sobe * 0.07 - pousa * 0.13),
    };
  });
  return {
    centros: [bolas[0].centro, bolas[1].centro, bolas[2].centro],
    raios: [bolas[0].raio, bolas[1].raio, bolas[2].raio],
    achata: [bolas[0].achata, bolas[1].achata, bolas[2].achata],
    traco: [suave((m - 0.42) / 0.24), suave((m - 0.6) / 0.34)],
    tubo: 0.33,
    liga: entre(0.34, 0.1, suave((m - 0.5) / 0.5)),
  };
}
