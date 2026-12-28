import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { formatBRL, formatBRLWhole } from "@/lib/format";
import {
  bpsToPercentLabel,
  COMMISSION_HOLD_DAYS,
  COMMISSION_TIERS,
  MIN_PAYOUT_CENTS,
  REFERRAL_COOKIE_DAYS,
} from "@/modules/affiliates/config";
import { CAMPOS, filma, type Quadro } from "@/app/(marketing)/afiliados/_blocos/blocos";
import { naTela } from "@/app/(marketing)/afiliados/_blocos/camera";
import { lugaresAMostra, MAXIMO_DE_CLIENTES, VAGAS } from "@/app/(marketing)/afiliados/_blocos/carteira";
import {
  DEITADA,
  DURACAO_S,
  EM_PE,
  escadaEm,
  lugarParado,
  mesDaSimulacao,
  mesEm,
  MESES,
  PARTIDA_S,
  primeiroBlocoEm,
} from "@/app/(marketing)/afiliados/_blocos/escada";
import { criaMostruario } from "@/app/(marketing)/afiliados/_blocos/mostruario";
import {
  CARTEIRA_INICIAL,
  FILMES_AFILIADO,
  NIVEIS,
  PASSOS_AFILIADO,
  PERGUNTAS_AFILIADOS,
  PLANO_EXEMPLO,
  RESUMO,
} from "@/app/(marketing)/afiliados/conteudo";
import { clientesEm, posicaoDe } from "@/app/(marketing)/afiliados/regua";

const naPagina = (arquivo: string) => existsSync(join(process.cwd(), "public/landing", arquivo));
const resposta = (pergunta: string) => PERGUNTAS_AFILIADOS.find(({ q }) => q === pergunta)!.a;

/** Os blocos de um quadro, como a placa de vídeo os recebe. */
function lidos({ blocos, total }: Quadro) {
  return Array.from({ length: total }, (_, i) => {
    const campos = blocos.subarray(i * CAMPOS, (i + 1) * CAMPOS);
    return { x: campos[0], base: campos[1] - campos[4], altura: campos[4] * 2, coral: campos[6] === 1, vaga: campos[8] === 1 };
  });
}

/** Onde começam e terminam os blocos na largura do palco, de 0 a 1. */
function lados({ blocos, total, vista }: Quadro, proporcao: number) {
  const camera = filma(vista(proporcao), proporcao);
  const cantos = Array.from({ length: total }, (_, i) => blocos.subarray(i * CAMPOS, (i + 1) * CAMPOS)).flatMap(
    ([x, y, z, largura, altura, fundo]) =>
      [-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [-1, 1].map((c) => naTela(camera, [x + a * largura, y + b * altura, z + c * fundo])[0]))),
  );
  return [Math.min(...cantos), Math.max(...cantos)];
}

/** Instantes da escada, do primeiro bloco no chão ao fim. */
const INSTANTES = Array.from({ length: 200 }, (_, i) => PARTIDA_S + ((DURACAO_S - PARTIDA_S) * i) / 199);

describe("afiliados: textos que saem das regras do programa", () => {
  it("cita no FAQ a comissão e a entrada de cada nível", () => {
    const comissao = resposta("Quanto é a comissão?");
    for (const { bps, minSales } of COMMISSION_TIERS) {
      expect(comissao).toContain(bpsToPercentLabel(bps));
      if (minSales) expect(comissao).toContain(`${bpsToPercentLabel(bps)} a partir de ${minSales}`);
    }
    expect(RESUMO).toContain(`de ${NIVEIS[0].comissao} a ${NIVEIS.at(-1)!.comissao}`);
  });

  it("cita os prazos e o valor mínimo", () => {
    const pagamento = resposta("Quando e como eu recebo?");
    expect(pagamento).toContain(`${COMMISSION_HOLD_DAYS} dias`);
    expect(pagamento).toContain(formatBRLWhole(MIN_PAYOUT_CENTS));
    expect(resposta("Por quanto tempo o meu link vale?")).toContain(`${REFERRAL_COOKIE_DAYS} dias`);
  });

  it("não deixa buraco nem sobra entre um nível e o próximo", () => {
    expect(NIVEIS[0].de).toBe(1);
    NIVEIS.slice(1).forEach(({ de }, i) => expect(NIVEIS[i].ate).toBe(de - 1));
    expect(NIVEIS.at(-1)!.ate).toBeNull();
  });
});

describe("afiliados: vídeos e imagens", () => {
  it("tem um filme por passo, com imagem parada e versão de celular", () => {
    expect(FILMES_AFILIADO).toHaveLength(PASSOS_AFILIADO.length);
    for (const nome of FILMES_AFILIADO) {
      for (const arquivo of [`${nome}.mp4`, `${nome}.webp`, `${nome}-m.mp4`, `${nome}-m.webp`]) {
        expect(naPagina(arquivo), arquivo).toBe(true);
      }
    }
  });

  it("tem a imagem parada de cada cena 3D, para quem não vai vê-la animada", () => {
    const escada = ["inicio", "pronta"].flatMap((nome) => [`escada-${nome}.webp`, `escada-${nome}-m.webp`]);
    for (const arquivo of [...escada, "escada-pronta.png", "carteira.webp", "bloco.webp"]) {
      expect(naPagina(arquivo), arquivo).toBe(true);
    }
  });
});

describe("afiliados: escada do topo", () => {
  const preco = PLANO_EXEMPLO.priceCents;

  it("soma o que cada mês rende, com a comissão que vale naquele mês", () => {
    // A tabela é a do plano Pro a R$ 399: se o preço mudar, os valores aqui mudam junto.
    expect(preco).toBe(39_900);
    expect([1, 4, 5, 12].map((mes) => mesDaSimulacao(mes, preco).centavos)).toEqual([1_995, 7_980, 19_950, 47_880]);
  });

  it("termina com um bloco por cliente em cada mês, e a primeira indicação em todos eles", () => {
    const blocos = lidos(escadaEm(DURACAO_S));
    expect(blocos).toHaveLength((MESES * (MESES + 1)) / 2);
    const corais = blocos.filter(({ coral }) => coral);
    expect(corais.map(({ x }) => Math.round(x))).toEqual(Array.from({ length: MESES }, (_, i) => i + 1));
    for (const { base } of corais) expect(base).toBeCloseTo(0);
  });

  it("dobra a altura dos blocos quando a comissão dobra", () => {
    const altura = (mes: number) => lidos(escadaEm(DURACAO_S)).find(({ x }) => Math.round(x) === mes)!.altura;
    expect(altura(5) / altura(4)).toBeCloseTo(mesDaSimulacao(5, preco).bps / mesDaSimulacao(4, preco).bps);
  });

  it("conta os meses em ordem, do primeiro ao último", () => {
    const meses = INSTANTES.map(mesEm);
    expect(meses[0]).toBe(1);
    expect(meses.at(-1)).toBe(MESES);
    expect(meses).toEqual([...meses].sort((a, b) => a - b));
  });

  it("deixa espaço para o valor acima dos blocos, do começo ao fim", () => {
    // Dos lados, quem segura o rótulo é o CSS. Para cima, ele tem 70px de altura e, no
    // menor celular (palco de 288px), ainda usa os 16px de margem que há sobre o palco.
    const ROTULO = 70;
    for (const instante of INSTANTES) {
      expect(lugarParado(instante, DEITADA)[1] * (1024 / DEITADA)).toBeGreaterThan(ROTULO);
      expect(lugarParado(instante, EM_PE)[1] * 288 + 16).toBeGreaterThan(ROTULO);
    }
  });

  it("no computador, escreve o valor sempre à direita do texto do topo", () => {
    for (const instante of INSTANTES) expect(lugarParado(instante, DEITADA)[0]).toBeGreaterThan(0.5);
  });

  it("abre a câmera a tempo: nenhuma coluna chega à borda do palco", () => {
    for (const instante of INSTANTES) {
      for (const proporcao of [EM_PE, DEITADA]) {
        const [esquerda, direita] = lados(escadaEm(instante), proporcao);
        expect(esquerda).toBeGreaterThan(0.04);
        expect(direita).toBeLessThan(0.96);
      }
    }
  });

  it("fecha a página com um bloco só, o da primeira indicação", () => {
    const blocos = lidos(primeiroBlocoEm(PARTIDA_S));
    expect(blocos).toHaveLength(1);
    expect(blocos[0].coral).toBe(true);
    expect(blocos[0].base).toBeCloseTo(0);
  });
});

describe("afiliados: simulador", () => {
  it("abre onde a escada do topo termina", () => {
    const { clientes, centavos } = mesDaSimulacao(MESES, PLANO_EXEMPLO.priceCents);
    expect(CARTEIRA_INICIAL.clientes).toBe(clientes);
    expect(formatBRL(CARTEIRA_INICIAL.centavosPorCliente * clientes)).toBe(formatBRL(centavos));
  });

  it("dá um lugar para cada cliente e fecha um tabuleiro por nível", () => {
    expect(VAGAS).toHaveLength(MAXIMO_DE_CLIENTES);
    expect(new Set(VAGAS.map(({ x, z }) => `${x}:${z}`)).size).toBe(MAXIMO_DE_CLIENTES);
    const lados = (quantos: number) => {
      const vagas = VAGAS.slice(0, quantos);
      return [new Set(vagas.map(({ x }) => x)).size, new Set(vagas.map(({ z }) => z)).size];
    };
    expect(lados(5)).toEqual([3, 3]);
    expect(lados(25)).toEqual([5, 5]);
    expect(lados(100)).toEqual([10, 10]);
    expect(lados(MAXIMO_DE_CLIENTES)).toEqual([12, 10]);
  });

  it("mostra no chão os lugares que faltam para o próximo nível", () => {
    expect([1, 5, 12, 25, 99].map(lugaresAMostra)).toEqual([5, 25, 25, 100, 100]);
    expect(lugaresAMostra(100)).toBe(MAXIMO_DE_CLIENTES);
  });

  it("vai de cada quantidade de clientes para a régua e volta para a mesma", () => {
    for (let clientes = 1; clientes <= MAXIMO_DE_CLIENTES; clientes++) {
      expect(clientesEm(posicaoDe(clientes))).toBe(clientes);
    }
  });

  it("dá a mesma largura a cada nível e não passa das pontas", () => {
    expect(NIVEIS.map(({ de }) => posicaoDe(de))).toEqual([0, 0.25, 0.5, 0.75]);
    expect(clientesEm(-3)).toBe(1);
    expect(clientesEm(3)).toBe(MAXIMO_DE_CLIENTES);
  });

  it("espera os blocos saírem para aproximar a câmera", () => {
    const mostruario = criaMostruario(CARTEIRA_INICIAL);
    const { centavosPorCliente } = CARTEIRA_INICIAL;
    mostruario.muda({ clientes: MAXIMO_DE_CLIENTES, centavosPorCliente });
    mostruario.salta();
    mostruario.muda({ clientes: 1, centavosPorCliente });
    for (let i = 0; i < 90; i++) {
      const [esquerda, direita] = lados(mostruario.anda(1 / 60), 1.5);
      expect(esquerda).toBeGreaterThan(0.04);
      expect(direita).toBeLessThan(0.96);
    }
  });

  it("acomoda os blocos e para de desenhar", () => {
    const mostruario = criaMostruario(CARTEIRA_INICIAL);
    for (const clientes of [12, 61, 120, 3]) {
      mostruario.muda({ clientes, centavosPorCliente: CARTEIRA_INICIAL.centavosPorCliente });
      let quadro = mostruario.anda(1 / 60);
      for (let i = 0; i < 60 * 4 && quadro.segue; i++) quadro = mostruario.anda(1 / 60);
      expect(quadro.segue, `${clientes} clientes`).toBe(false);
      const blocos = lidos(quadro);
      expect(blocos.filter(({ vaga }) => !vaga)).toHaveLength(clientes);
      expect(blocos.filter(({ vaga }) => vaga)).toHaveLength(lugaresAMostra(clientes) - clientes);
      expect(blocos.filter(({ coral }) => coral)).toHaveLength(1);
    }
  });
});
