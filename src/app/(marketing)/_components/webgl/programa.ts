/** Compilar leva centenas de milissegundos em alguns aparelhos: pergunte antes de desenhar. */
export type EstadoDaCena = "compilando" | "pronta" | "falhou";

function compila(gl: WebGL2RenderingContext, tipo: number, fonte: string) {
  const shader = gl.createShader(tipo);
  if (!shader) return null;
  gl.shaderSource(shader, fonte);
  gl.compileShader(shader);
  return shader;
}

export type Programa = {
  programa: WebGLProgram;
  estado: () => EstadoDaCena;
  /** Onde fica cada uniforme. Só vale depois de `estado()` responder "pronta". */
  lugares: <Nome extends string>(nomes: readonly Nome[]) => Record<Nome, WebGLUniformLocation | null>;
  destroi: () => void;
};

/** Manda compilar e ligar, sem esperar a resposta: quem espera é `estado()`. */
export function criaPrograma(gl: WebGL2RenderingContext, vertice: string, fragmento: string): Programa | null {
  const programa = gl.createProgram();
  const partes = [compila(gl, gl.VERTEX_SHADER, vertice), compila(gl, gl.FRAGMENT_SHADER, fragmento)];
  if (!programa || !partes[0] || !partes[1]) return null;
  for (const parte of partes) gl.attachShader(programa, parte!);
  gl.linkProgram(programa);

  // Com a extensão dá para saber se terminou sem segurar a página à espera da resposta.
  const paralelo = gl.getExtension("KHR_parallel_shader_compile");
  let ligado = false;

  return {
    programa,
    estado() {
      if (ligado) return "pronta";
      if (paralelo && !gl.getProgramParameter(programa, paralelo.COMPLETION_STATUS_KHR)) return "compilando";
      ligado = Boolean(gl.getProgramParameter(programa, gl.LINK_STATUS));
      return ligado ? "pronta" : "falhou";
    },
    lugares: <Nome extends string>(nomes: readonly Nome[]) =>
      Object.fromEntries(nomes.map((nome) => [nome, gl.getUniformLocation(programa, nome)])) as Record<
        Nome,
        WebGLUniformLocation | null
      >,
    destroi() {
      gl.deleteProgram(programa);
      for (const parte of partes) gl.deleteShader(parte);
    },
  };
}
