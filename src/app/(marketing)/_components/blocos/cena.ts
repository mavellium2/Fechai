import { criaPrograma, type EstadoDaCena, type Programa } from "../webgl/programa";
import { CAMPOS, filma, type Quadro } from "./blocos";
import { cobre, type Caixa, type Camera } from "./camera";
import {
  alvoDaPlanta,
  alvoDaSombra,
  criaGeometria,
  folhaDeRotulos,
  LADO_DA_PLANTA,
  LADO_DA_SOMBRA,
  numerosDoChao,
  UNIDADE,
  type Rotulo,
} from "./recursos";
import { FRAGMENTO_ALTURA, FRAGMENTO_BLOCO, FRAGMENTO_CHAO, FRAGMENTO_NADA, VERTICE_BLOCO, VERTICE_CHAO } from "./shader";

/** "noite" tem brasa e reflexo no chão; "dia" tem só sombra, para ficar sobre o papel. */
export type Tom = "noite" | "dia";

export type Cena = {
  estado: () => EstadoDaCena;
  /** Desenha e devolve a câmera usada, para quem escreve por cima da cena. */
  desenha: (quadro: Quadro, giro?: [number, number]) => Camera;
  destroi: () => void;
};

const UNIFORMES = [
  "uMatriz", "uLuz", "uSombra", "uAltura", "uPlanta", "uTeto", "uDia", "uOlho", "uEspelho",
  "uCena", "uChao", "uTela", "uBrasa", "uCheio", "uMeses", "uNumeros", "uRotulos",
] as const;
type Parte = { programa: WebGLProgram; lugar: Record<(typeof UNIFORMES)[number], WebGLUniformLocation | null> };

type Palco = {
  gl: WebGL2RenderingContext;
  dia: boolean;
  partes: Record<"bloco" | "altura" | "sombra" | "chao", Parte>;
  geometria: ReturnType<typeof criaGeometria>;
  naSombra: WebGLFramebuffer | null;
  naPlanta: WebGLFramebuffer | null;
};

type Vista4 = [number, number, number, number];
/** O que vale para o quadro inteiro, em todos os passos do desenho. */
type Ambiente = { sol: Float32Array; planta: Vista4; chao: Vista4; teto: number; cena: Vista4; flutua: number };

const tamanho = ({ min, max }: Caixa) => [max[0] - min[0], max[1] - min[1], max[2] - min[2]] as const;

/** Retângulo do chão em volta da cena: canto e tamanho. */
function terreno(caixa: Caixa, margem: number): Vista4 {
  const [largura, , fundo] = tamanho(caixa);
  return [caixa.min[0] - margem, caixa.min[2] - margem, largura + 2 * margem, fundo + 2 * margem];
}

function ambienteDe(caixa: Caixa, flutua = 0): Ambiente {
  const { min, max } = caixa;
  // Bloco caindo passa do alto da caixa: a sombra dele também precisa caber.
  const comFolga: Caixa = { min: [min[0] - 0.6, 0, min[2] - 0.6], max: [max[0] + 0.6, max[1] + 2.4, max[2] + 0.6] };
  return {
    sol: cobre(comFolga, [0.55, -0.8, -0.6]),
    planta: terreno(caixa, 3),
    chao: terreno(caixa, 4.2),
    teto: max[1] + 2.5,
    cena: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2, Math.hypot(...tamanho(caixa)) / 2],
    flutua,
  };
}

/** Vista de cima: x vira horizontal e z vira vertical, na mesma conta que o shader usa para ler. */
function deCima([x, z, largura, fundo]: Vista4, teto: number) {
  return new Float32Array([
    2 / largura, 0, 0, 0,
    0, 0, -1 / teto, 0,
    0, 2 / fundo, 0, 0,
    (-2 * x) / largura - 1, (-2 * z) / fundo - 1, 0, 1,
  ]);
}

function usa({ gl, dia }: Palco, { programa, lugar }: Parte, matriz: Float32Array, { sol, planta, teto, cena, flutua }: Ambiente) {
  gl.useProgram(programa);
  gl.uniformMatrix4fv(lugar.uMatriz, false, matriz);
  gl.uniformMatrix4fv(lugar.uLuz, false, sol);
  gl.uniform1i(lugar.uSombra, UNIDADE.sombra);
  gl.uniform1i(lugar.uAltura, UNIDADE.altura);
  gl.uniform1i(lugar.uNumeros, UNIDADE.numeros);
  gl.uniform1i(lugar.uRotulos, UNIDADE.rotulos);
  gl.uniform4fv(lugar.uPlanta, planta);
  gl.uniform4fv(lugar.uCena, cena);
  gl.uniform1f(lugar.uTeto, teto);
  gl.uniform1f(lugar.uDia, dia ? 1 : 0);
  gl.uniform1f(lugar.uCheio, 1 - flutua);
  gl.uniform2f(lugar.uTela, gl.drawingBufferWidth, gl.drawingBufferHeight);
  gl.uniform1f(lugar.uEspelho, 0);
  return lugar;
}

function cubos({ gl, geometria }: Palco, total: number) {
  gl.bindVertexArray(geometria.cubo);
  gl.drawElementsInstanced(gl.TRIANGLES, geometria.indices, gl.UNSIGNED_SHORT, 0, total);
}

/** Dois mapas pequenos por quadro: a sombra da luz e a altura vista de cima. */
function desenhaMapas(palco: Palco, ambiente: Ambiente, total: number) {
  const { gl, partes } = palco;
  gl.bindFramebuffer(gl.FRAMEBUFFER, palco.naSombra);
  gl.viewport(0, 0, LADO_DA_SOMBRA, LADO_DA_SOMBRA);
  gl.clear(gl.DEPTH_BUFFER_BIT);
  usa(palco, partes.sombra, ambiente.sol, ambiente);
  cubos(palco, total);

  gl.bindFramebuffer(gl.FRAMEBUFFER, palco.naPlanta);
  gl.viewport(0, 0, LADO_DA_PLANTA, LADO_DA_PLANTA);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  usa(palco, partes.altura, deCima(ambiente.planta, ambiente.teto), ambiente);
  gl.frontFace(gl.CW);
  cubos(palco, total);
  gl.frontFace(gl.CCW);
  gl.activeTexture(gl.TEXTURE0 + UNIDADE.altura);
  gl.generateMipmap(gl.TEXTURE_2D);
}

/** Os mesmos blocos de cabeça para baixo: é o reflexo no chão. */
function desenhaReflexo(palco: Palco, ambiente: Ambiente, camera: Camera, total: number) {
  const { gl, partes } = palco;
  const lugar = usa(palco, partes.bloco, camera.matriz, ambiente);
  gl.uniform1f(lugar.uEspelho, 1);
  gl.uniform3f(lugar.uOlho, camera.olho[0], -camera.olho[1], camera.olho[2]);
  gl.frontFace(gl.CW);
  cubos(palco, total);
  gl.frontFace(gl.CCW);
}

function desenhaChao(palco: Palco, ambiente: Ambiente, camera: Camera, { meses, brasa = [0, 0, 0, 0] }: Quadro) {
  const { gl, partes, geometria } = palco;
  const lugar = usa(palco, partes.chao, camera.matriz, ambiente);
  gl.uniform4fv(lugar.uChao, ambiente.chao);
  gl.uniform4f(lugar.uBrasa, ...brasa);
  gl.uniform1f(lugar.uMeses, meses);
  gl.enable(gl.BLEND);
  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.CULL_FACE);
  gl.bindVertexArray(geometria.chao);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  gl.disable(gl.BLEND);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.CULL_FACE);
}

function desenhaBlocos(palco: Palco, ambiente: Ambiente, camera: Camera, total: number) {
  const lugar = usa(palco, palco.partes.bloco, camera.matriz, ambiente);
  palco.gl.uniform3f(lugar.uOlho, ...camera.olho);
  cubos(palco, total);
}

function montaPalco(gl: WebGL2RenderingContext, dia: boolean, programas: Record<keyof Palco["partes"], Programa>): Palco {
  const parte = ({ programa, lugares }: Programa): Parte => ({ programa, lugar: lugares(UNIFORMES) });
  const palco: Palco = {
    gl,
    dia,
    partes: {
      bloco: parte(programas.bloco),
      altura: parte(programas.altura),
      sombra: parte(programas.sombra),
      chao: parte(programas.chao),
    },
    geometria: criaGeometria(gl),
    naSombra: alvoDaSombra(gl),
    naPlanta: alvoDaPlanta(gl),
  };
  numerosDoChao(gl);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.CULL_FACE);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 0);
  return palco;
}

function desenhaQuadro(palco: Palco, quadro: Quadro, ambiente: Ambiente, camera: Camera) {
  const { gl } = palco;
  const { blocos, total } = quadro;
  gl.bindBuffer(gl.ARRAY_BUFFER, palco.geometria.blocos);
  gl.bufferData(gl.ARRAY_BUFFER, blocos.subarray(0, total * CAMPOS), gl.DYNAMIC_DRAW);
  desenhaMapas(palco, ambiente, total);

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  if (!palco.dia) desenhaReflexo(palco, ambiente, camera, total);
  desenhaChao(palco, ambiente, camera, quadro);
  // Nada do que está acima do chão fica atrás do que está abaixo dele.
  gl.clear(gl.DEPTH_BUFFER_BIT);
  desenhaBlocos(palco, ambiente, camera, total);
}

type Impressos = { rotulos?: readonly Rotulo[]; aoImprimir?: () => void };

/** Monta a cena. Devolve `null` sem WebGL2: quem chama mantém a imagem parada. */
export function criaCena(canvas: HTMLCanvasElement, tom: Tom, { rotulos = [], aoImprimir }: Impressos = {}): Cena | null {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    antialias: true,
    premultipliedAlpha: true,
    powerPreference: "low-power",
  });
  if (!gl) return null;
  const bloco = criaPrograma(gl, VERTICE_BLOCO, FRAGMENTO_BLOCO);
  const altura = criaPrograma(gl, VERTICE_BLOCO, FRAGMENTO_ALTURA);
  const sombra = criaPrograma(gl, VERTICE_BLOCO, FRAGMENTO_NADA);
  const chao = criaPrograma(gl, VERTICE_CHAO, FRAGMENTO_CHAO);
  if (!bloco || !altura || !sombra || !chao) return null;
  const programas = [bloco, altura, sombra, chao];
  let palco: Palco | null = null;

  return {
    estado() {
      if (palco) return "pronta";
      const estados = programas.map((programa) => programa.estado());
      if (estados.includes("falhou")) return "falhou";
      if (estados.includes("compilando")) return "compilando";
      palco = montaPalco(gl, tom === "dia", { bloco, altura, sombra, chao });
      folhaDeRotulos(gl, []);
      // A letra do site pode chegar depois da cena: os rótulos esperam por ela e pedem outro quadro.
      if (rotulos.length) document.fonts.ready.then(() => folhaDeRotulos(gl, rotulos)).then(aoImprimir);
      return "pronta";
    },
    desenha(quadro, giro) {
      const proporcao = canvas.width / canvas.height;
      const vista = quadro.vista(proporcao);
      const camera = filma(vista, proporcao, giro);
      if (palco) desenhaQuadro(palco, quadro, ambienteDe(vista.caixa, quadro.flutua), camera);
      return camera;
    },
    // Sem `loseContext()`: o React monta o efeito duas vezes em desenvolvimento e
    // o mesmo canvas devolveria um contexto já perdido.
    destroi: () => programas.forEach((programa) => programa.destroi()),
  };
}
