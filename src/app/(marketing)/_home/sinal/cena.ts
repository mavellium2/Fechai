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
  /** Compilar leva centenas de milissegundos em alguns aparelhos: pergunte antes de desenhar. */
  estado: () => "compilando" | "pronta" | "falhou";
  desenha: (quadro: Quadro) => void;
  destroi: () => void;
};

function compila(gl: WebGL2RenderingContext, tipo: number, fonte: string) {
  const shader = gl.createShader(tipo);
  if (!shader) return null;
  gl.shaderSource(shader, fonte);
  gl.compileShader(shader);
  return shader;
}

type Lugares = Record<Uniforme, WebGLUniformLocation | null>;

/** Liga o programa pronto a um triângulo que cobre a tela e guarda onde fica cada uniforme. */
function prepara(gl: WebGL2RenderingContext, programa: WebGLProgram): Lugares {
  gl.useProgram(programa);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const atributo = gl.getAttribLocation(programa, "a");
  gl.enableVertexAttribArray(atributo);
  gl.vertexAttribPointer(atributo, 2, gl.FLOAT, false, 0, 0);
  return Object.fromEntries(UNIFORMES.map((nome) => [nome, gl.getUniformLocation(programa, nome)])) as Lugares;
}

/** Monta o programa. Devolve `null` sem WebGL2: quem chama mantém a imagem parada. */
export function criaCena(canvas: HTMLCanvasElement): Cena | null {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    antialias: false,
    premultipliedAlpha: true,
    powerPreference: "low-power",
  });
  if (!gl) return null;

  const programa = gl.createProgram();
  const vertice = compila(gl, gl.VERTEX_SHADER, VERTICE);
  const fragmento = compila(gl, gl.FRAGMENT_SHADER, FRAGMENTO);
  if (!programa || !vertice || !fragmento) return null;
  gl.attachShader(programa, vertice);
  gl.attachShader(programa, fragmento);
  gl.linkProgram(programa);

  // Com a extensão dá para saber se terminou sem segurar a página à espera da resposta.
  const paralelo = gl.getExtension("KHR_parallel_shader_compile");
  let lugar: Lugares | null = null;

  return {
    estado() {
      if (lugar) return "pronta";
      if (paralelo && !gl.getProgramParameter(programa, paralelo.COMPLETION_STATUS_KHR)) return "compilando";
      if (!gl.getProgramParameter(programa, gl.LINK_STATUS)) return "falhou";
      lugar = prepara(gl, programa);
      return "pronta";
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
    destroi() {
      gl.deleteProgram(programa);
      gl.deleteShader(vertice);
      gl.deleteShader(fragmento);
    },
  };
}
