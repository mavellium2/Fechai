/** Um lado da face: metade dos vértices é do canto negativo, metade do positivo. */
function amostra(i: number, divisoes: number): [canto: number, inclina: number] {
  const depois = i > divisoes;
  const angulo = ((depois ? i - divisoes - 1 : i - divisoes) / divisoes) * (Math.PI / 4);
  return [depois ? 1 : -1, Math.tan(angulo)];
}

/**
 * Cubo de cantos redondos, sem tamanho: cada vértice diz de qual canto é (−1 ou 1 em
 * cada eixo) e para onde aponta. O tamanho entra por bloco, no shader, e por isso um
 * bloco mais alto não estica o arredondado.
 */
export function cuboRedondo(divisoes = 3) {
  const lado = 2 * (divisoes + 1);
  const vertices: number[] = [];
  const indices: number[] = [];

  for (let eixo = 0; eixo < 3; eixo++) {
    for (const sentido of [1, -1]) {
      const inicio = vertices.length / 6;
      for (let j = 0; j < lado; j++) {
        for (let i = 0; i < lado; i++) {
          const [cantoU, u] = amostra(i, divisoes);
          const [cantoV, v] = amostra(j, divisoes);
          const norma = Math.hypot(1, u, v);
          const canto = [0, 0, 0];
          const normal = [0, 0, 0];
          canto[eixo] = sentido;
          canto[(eixo + 1) % 3] = cantoU;
          canto[(eixo + 2) % 3] = cantoV;
          normal[eixo] = sentido / norma;
          normal[(eixo + 1) % 3] = u / norma;
          normal[(eixo + 2) % 3] = v / norma;
          vertices.push(...canto, ...normal);
          if (i === lado - 1 || j === lado - 1) continue;
          const a = inicio + j * lado + i;
          const [b, c, d] = [a + 1, a + lado + 1, a + lado];
          if (sentido > 0) indices.push(a, b, c, a, c, d);
          else indices.push(a, c, b, a, d, c);
        }
      }
    }
  }
  return { vertices: new Float32Array(vertices), indices: new Uint16Array(indices) };
}
