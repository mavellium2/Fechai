import { CAMPOS } from "./blocos";
import { cuboRedondo } from "./malha";

export const LADO_DA_SOMBRA = 1024;
export const LADO_DA_PLANTA = 256;
/** Em que unidade fica cada textura. */
export const UNIDADE = { sombra: 0, altura: 1, numeros: 2, rotulos: 3 } as const;
const MESES_NO_CHAO = 12;

type GL = WebGL2RenderingContext;

function textura(gl: GL, unidade: number, filtro: number) {
  const mapa = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unidade);
  gl.bindTexture(gl.TEXTURE_2D, mapa);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filtro);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return mapa;
}

/** Quadro só de profundidade, visto da luz: diz o que está na sombra. */
export function alvoDaSombra(gl: GL) {
  const mapa = textura(gl, UNIDADE.sombra, gl.LINEAR);
  gl.texImage2D(
    gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, LADO_DA_SOMBRA, LADO_DA_SOMBRA, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null,
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  const quadro = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, quadro);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, mapa, 0);
  return quadro;
}

/** Altura vista de cima. As versões menores dela servem de média da vizinhança. */
export function alvoDaPlanta(gl: GL) {
  const mapa = textura(gl, UNIDADE.altura, gl.LINEAR_MIPMAP_LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, LADO_DA_PLANTA, LADO_DA_PLANTA, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  const fundo = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, fundo);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, LADO_DA_PLANTA, LADO_DA_PLANTA);
  const quadro = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, quadro);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, mapa, 0);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, fundo);
  return quadro;
}

/** Os números dos meses, escritos uma vez e deitados no chão pelo shader. */
export function numerosDoChao(gl: GL) {
  const folha = document.createElement("canvas");
  folha.width = MESES_NO_CHAO * 128;
  folha.height = 64;
  const tinta = folha.getContext("2d");
  if (tinta) {
    tinta.font = `600 50px ${getComputedStyle(document.body).fontFamily}`;
    tinta.textAlign = "center";
    tinta.textBaseline = "middle";
    tinta.fillStyle = "#fff";
    for (let mes = 1; mes <= MESES_NO_CHAO; mes++) tinta.fillText(String(mes), (mes - 0.5) * 128, 34);
  }
  textura(gl, UNIDADE.numeros, gl.LINEAR_MIPMAP_LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, folha);
  gl.generateMipmap(gl.TEXTURE_2D);
}

/** Desenha em branco o que vai impresso em um bloco. A origem é o meio dele, e `altura` é a altura da face. */
export type Rotulo = (tinta: CanvasRenderingContext2D, altura: number) => void;

/** Cada rótulo cabe em uma face de até quatro vezes a altura. O shader conhece estas medidas. */
const ROTULO = { largura: 512, altura: 128, porLinha: 4 };

/** Escreve todos os rótulos em uma folha só, em preto e branco. */
export function folhaDeRotulos(gl: GL, rotulos: readonly Rotulo[]) {
  const { largura, altura, porLinha } = ROTULO;
  const folha = document.createElement("canvas");
  folha.width = porLinha * largura;
  folha.height = Math.max(1, Math.ceil(rotulos.length / porLinha)) * altura;
  const tinta = folha.getContext("2d");
  if (tinta) {
    tinta.fillRect(0, 0, folha.width, folha.height);
    rotulos.forEach((desenha, i) => {
      tinta.save();
      tinta.translate(((i % porLinha) + 0.5) * largura, (Math.floor(i / porLinha) + 0.5) * altura);
      tinta.fillStyle = tinta.strokeStyle = "#fff";
      desenha(tinta, altura);
      tinta.restore();
    });
  }
  textura(gl, UNIDADE.rotulos, gl.LINEAR_MIPMAP_LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, folha);
  gl.generateMipmap(gl.TEXTURE_2D);
}

type Parte = [lugar: number, tamanho: number, inicio: number];

function atributos(gl: GL, campos: number, partes: Parte[], porBloco: boolean) {
  for (const [lugar, tamanho, inicio] of partes) {
    gl.enableVertexAttribArray(lugar);
    gl.vertexAttribPointer(lugar, tamanho, gl.FLOAT, false, campos * 4, inicio * 4);
    if (porBloco) gl.vertexAttribDivisor(lugar, 1);
  }
}

function buffer(gl: GL, dados: Float32Array | null) {
  const novo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, novo);
  if (dados) gl.bufferData(gl.ARRAY_BUFFER, dados, gl.STATIC_DRAW);
  return novo;
}

/** Um cubo só, repetido por bloco, e um quadrado para o chão. */
export function criaGeometria(gl: GL) {
  const { vertices, indices } = cuboRedondo();
  const cubo = gl.createVertexArray();
  gl.bindVertexArray(cubo);
  buffer(gl, vertices);
  atributos(gl, 6, [[0, 3, 0], [1, 3, 3]], false);
  const blocos = buffer(gl, null);
  atributos(gl, CAMPOS, [[2, 3, 0], [3, 3, 3], [4, 4, 6]], true);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

  const chao = gl.createVertexArray();
  gl.bindVertexArray(chao);
  buffer(gl, new Float32Array([0, 0, 0, 1, 1, 0, 1, 1]));
  atributos(gl, 2, [[0, 2, 0]], false);
  return { cubo, blocos, chao, indices: indices.length };
}
