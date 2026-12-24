import { criaCena } from "./cena";

export type EstadoSinal = "digitando" | "pronto";

export type Motor = {
  vai: (estado: EstadoSinal) => void;
  destroi: () => void;
};

export const ZOOM = 7;
/** Giro de repouso do check: de três quartos, para o volume aparecer. */
export const GIRO_CHECK: [number, number] = [-0.3, 0.03];
const FORMA_S = 0.95;
const DESFAZ_S = 0.5;
/** Acima disto o aparelho não acompanha 60 quadros: a resolução cede antes da fluidez. */
const QUADRO_LENTO_MS = 24;
const AMOSTRA = 24;
const ESCALA_MINIMA = 0.75;

/** Quantos pixels desenhar por pixel de CSS, cedendo quando o aparelho não acompanha. */
function criaEscala() {
  let escala = Math.min(window.devicePixelRatio || 1, 2);
  let soma = 0;
  let quadros = 0;
  return {
    valor: () => escala,
    /** Devolve `true` quando a escala acabou de cair. */
    mede(ms: number) {
      soma += ms;
      if (++quadros < AMOSTRA) return false;
      const lento = soma / quadros > QUADRO_LENTO_MS && escala > ESCALA_MINIMA;
      soma = 0;
      quadros = 0;
      if (lento) escala = Math.max(ESCALA_MINIMA, escala * 0.75);
      return lento;
    },
  };
}

/**
 * Laço de desenho. Só roda enquanto há o que mexer E o canvas está na tela: com o
 * check formado e o ponteiro parado, nenhum quadro é desenhado.
 */
export function criaMotor(canvas: HTMLCanvasElement, aoDesenhar: () => void): Motor | null {
  const cena = criaCena(canvas);
  if (!cena) return null;

  const escala = criaEscala();
  const giro: [number, number] = [0, 0];
  const mira: [number, number] = [0, 0];
  let alvo = 0;
  let morfo = 0;
  let segundos = 0;
  let antes = 0;
  let raf = 0;
  let visivel = false;
  let desenhou = false;

  function ajusta() {
    canvas.width = Math.max(1, Math.round(canvas.clientWidth * escala.valor()));
    canvas.height = Math.max(1, Math.round(canvas.clientHeight * escala.valor()));
  }

  const destino = (eixo: 0 | 1) => GIRO_CHECK[eixo] * morfo + mira[eixo];
  const parado = () =>
    alvo === 1 && morfo === 1 && Math.abs(destino(0) - giro[0]) + Math.abs(destino(1) - giro[1]) < 0.002;

  function quadro(agora: number) {
    raf = 0;
    const estado = cena!.estado();
    if (estado !== "pronta") {
      if (estado === "compilando") pede();
      return;
    }
    const ms = antes ? agora - antes : 16;
    antes = agora;
    const dt = Math.min(0.05, ms / 1000);
    segundos += dt;
    const passo = dt / (alvo ? FORMA_S : DESFAZ_S);
    morfo = alvo > morfo ? Math.min(alvo, morfo + passo) : Math.max(alvo, morfo - passo);
    const segue = 1 - Math.exp(-dt * 6);
    giro[0] += (destino(0) - giro[0]) * segue;
    giro[1] += (destino(1) - giro[1]) * segue;
    if (escala.mede(ms)) ajusta();
    cena!.desenha({ morfo, segundos, giro, zoom: ZOOM });
    if (!desenhou) {
      desenhou = true;
      aoDesenhar();
    }
    if (parado()) antes = 0;
    else pede();
  }

  function pede() {
    if (!raf && visivel && !document.hidden) raf = requestAnimationFrame(quadro);
  }
  function acorda() {
    antes = 0;
    pede();
  }

  function aoMover(evento: PointerEvent) {
    if (evento.pointerType !== "mouse" || !visivel) return;
    const caixa = canvas.getBoundingClientRect();
    mira[0] = ((evento.clientX - caixa.left - caixa.width / 2) / window.innerWidth) * -0.7;
    mira[1] = ((evento.clientY - caixa.top - caixa.height / 2) / window.innerHeight) * 0.36;
    pede();
  }

  const tamanho = new ResizeObserver(() => {
    ajusta();
    pede();
  });
  const naTela = new IntersectionObserver(([entrada]) => {
    visivel = entrada.isIntersecting;
    if (visivel) acorda();
  });
  tamanho.observe(canvas);
  naTela.observe(canvas);
  window.addEventListener("pointermove", aoMover, { passive: true });
  document.addEventListener("visibilitychange", acorda);

  return {
    vai(estado) {
      if (estado === "digitando" && alvo === 1) segundos = 0;
      alvo = estado === "pronto" ? 1 : 0;
      acorda();
    },
    destroi() {
      cancelAnimationFrame(raf);
      visivel = false;
      tamanho.disconnect();
      naTela.disconnect();
      window.removeEventListener("pointermove", aoMover);
      document.removeEventListener("visibilitychange", acorda);
      cena.destroi();
    },
  };
}
