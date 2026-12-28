import { criaPrograma, type EstadoDaCena } from "../../_components/webgl/programa";
import { poseEm } from "./pose";
import { FRAGMENTO, VERTICE } from "./shader";

const UNIFORMES = ["uRes", "uA", "uB", "uC", "uRaio", "uAchata", "uTraco", "uTubo", "uLiga", "uZoom", "uGiro"] as const;
type Uniforme = (typeof UNIFORMES)[number];

export type Quadro = {
  /** 0 = digitando, 1 = check. */
  morfo: number;
  segundos: number;
  /** Giro em radianos: horizontal e vertical. */
  giro: [number, number];
  zoom: number;
};

export type Cena = {
  estado: () => EstadoDaCena;
  desenha: (quadro: Quadro) => void;
  destroi: () => void;
};

type Lugares = Record<Uniforme, WebGLUniformLocation | null>;

/** Liga o programa pronto a um triângulo que cobre a tela. */
function prepara(gl: WebGL2RenderingContext, programa: WebGLProgram) {
  gl.useProgram(programa);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const atributo = gl.getAttribLocation(programa, "a");
  gl.enableVertexAttribArray(atributo);
  gl.vertexAttribPointer(atributo, 2, gl.FLOAT, false, 0, 0);
}

/** Monta o programa. Devolve `null` sem WebGL2: quem chama mantém a imagem parada. */
export function criaCena(canvas: HTMLCanvasElement): Cena | null {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    antialias: false,
    premultipliedAlpha: true,
    powerPreference: "low-power",
  });
  const sinal = gl && criaPrograma(gl, VERTICE, FRAGMENTO);
  if (!sinal) return null;
  let lugar: Lugares | null = null;

  return {
    estado() {
      const estado = sinal.estado();
      if (estado === "pronta" && !lugar) {
        prepara(gl, sinal.programa);
        lugar = sinal.lugares(UNIFORMES);
      }
      return estado;
    },
    desenha({ morfo, segundos, giro, zoom }) {
      if (!lugar) return;
      const pose = poseEm(morfo, segundos);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(lugar.uRes, canvas.width, canvas.height);
      gl.uniform3fv(lugar.uA, pose.centros[0]);
      gl.uniform3fv(lugar.uB, pose.centros[1]);
      gl.uniform3fv(lugar.uC, pose.centros[2]);
      gl.uniform3fv(lugar.uRaio, pose.raios);
      gl.uniform3fv(lugar.uAchata, pose.achata);
      gl.uniform2fv(lugar.uTraco, pose.traco);
      gl.uniform1f(lugar.uTubo, pose.tubo);
      gl.uniform1f(lugar.uLiga, pose.liga);
      gl.uniform1f(lugar.uZoom, zoom);
      gl.uniform2fv(lugar.uGiro, giro);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    // Sem `loseContext()`: o React monta o efeito duas vezes em desenvolvimento e
    // o mesmo canvas devolveria um contexto já perdido.
    destroi: sinal.destroi,
  };
}
