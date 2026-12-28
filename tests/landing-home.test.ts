import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  FRASE_TESTE,
  PASSOS,
  PERGUNTAS,
  PLANOS_PAGOS,
  TESTE,
} from "@/app/(marketing)/_components/content";
import { observaTela } from "@/app/(marketing)/_components/observaTela";
import { COLUNAS, ESTREIA, PESSOAS, colunaEm, quadroEm } from "@/app/(marketing)/_home/crm/pessoas";
import { PASSO, VOO } from "@/app/(marketing)/_home/crm/useAbertura";
import { FILMES } from "@/app/(marketing)/_home/funciona/filmes";
import { PASSO_PARADO, ROTEIRO, conversaDo } from "@/app/(marketing)/_home/hero/roteiro";
import { GRAUS_POR_FACE, patamar, posicaoNaLista } from "@/app/(marketing)/_home/jornada/geometria";
import { AMANHECE, ETAPAS, MOMENTOS } from "@/app/(marketing)/_home/jornada/momentos";
import { poseEm } from "@/app/(marketing)/_home/sinal/pose";

const naPagina = (arquivo: string) => existsSync(join(process.cwd(), "public/landing", arquivo));

describe("landing: textos que saem dos planos", () => {
  it("cita no FAQ o preço e o volume de cada plano pago", () => {
    const preco = PERGUNTAS.find(({ q }) => q === "Quanto custa o fechai?")!.a;
    for (const plano of PLANOS_PAGOS) {
      expect(preco).toContain(`${plano.priceLabel} por mês (${plano.name}`);
      expect(preco).toContain(plano.messagesPerMonth.toLocaleString("pt-BR"));
    }
  });

  it("descreve o teste com os limites do plano grátis", () => {
    expect(TESTE.trialDays).toBeGreaterThan(0);
    expect(FRASE_TESTE).toContain(`${TESTE.trialDays} dias`);
    expect(FRASE_TESTE).toContain(`${TESTE.messagesPerMonth} mensagens`);
    // A frase está no singular: com mais de um agente ela precisa mudar.
    expect(TESTE.maxAgents).toBe(1);
  });
});

describe("landing: vídeos do passo a passo", () => {
  it("tem um filme por passo, com imagem parada e versão de celular", () => {
    expect(FILMES).toHaveLength(PASSOS.length);
    for (const nome of FILMES) {
      for (const arquivo of [`${nome}.mp4`, `${nome}.webp`, `${nome}-m.mp4`, `${nome}-m.webp`]) {
        expect(naPagina(arquivo), arquivo).toBe(true);
      }
    }
  });
});

describe("landing: jornada", () => {
  it("fecha a volta do tambor com uma face por momento", () => {
    expect(MOMENTOS.length * GRAUS_POR_FACE).toBe(360);
  });

  it("começa de noite, amanhece no meio e só avança no quadro de vendas", () => {
    expect(AMANHECE).toBeGreaterThan(0);
    expect(AMANHECE).toBeLessThan(MOMENTOS.length);
    const etapas: number[] = MOMENTOS.map(({ etapa }) => etapa);
    expect(etapas).toEqual([...etapas].sort((a, b) => a - b));
    expect(etapas.at(-1)).toBe(ETAPAS.length - 1);
  });

  it("converte a linha de leitura em posição e não passa das pontas", () => {
    // Lista de 600px com 6 momentos: o meio do primeiro está em 50px.
    expect(posicaoNaLista(50, 0, 600, 6)).toBe(0);
    expect(posicaoNaLista(150, 0, 600, 6)).toBe(1);
    expect(posicaoNaLista(-900, 0, 600, 6)).toBe(0);
    expect(posicaoNaLista(9000, 0, 600, 6)).toBe(5);
    expect(posicaoNaLista(50, 0, 0, 6)).toBe(0);
  });

  it("deixa a face parada perto de cada momento e gira entre dois", () => {
    expect(patamar(2)).toBe(2);
    expect(patamar(2.2)).toBe(2);
    expect(patamar(2.5)).toBeCloseTo(2.5);
    expect(patamar(2.8)).toBe(3);
  });
});

describe("landing: quadro do CRM", () => {
  /** Tudo escrito: cada acontecimento e o próximo contato. */
  const total = ESTREIA.historia.length + 1;

  it("dá uma vaga só para cada pessoa, em todos os passos da abertura", () => {
    for (let passo = -1; passo <= total; passo++) {
      const lugares = quadroEm(passo).map(({ coluna, vaga }) => `${coluna}:${vaga}`);
      expect(new Set(lugares).size).toBe(PESSOAS.length);
    }
  });

  it("leva a estreia da primeira à última coluna, sem voltar", () => {
    const colunas = ESTREIA.historia.map((_, i) => colunaEm(ESTREIA, i + 1));
    expect(colunaEm(ESTREIA, -1)).toBe(0);
    expect(colunas[0]).toBe(0);
    expect(colunas).toEqual([...colunas].sort((a, b) => a - b));
    expect(colunas.at(-1)).toBe(COLUNAS.length - 1);
  });

  it("deixa as outras pessoas paradas enquanto a estreia anda", () => {
    const paradas = (passo: number) =>
      quadroEm(passo).flatMap(({ pessoa, coluna }) => (pessoa === ESTREIA ? [] : [`${pessoa.id}:${coluna}`]));
    expect(paradas(0)).toEqual(paradas(total));
  });

  it("termina a abertura em menos de cinco segundos, porque ela não tem botão de pausa", () => {
    expect(VOO + total * PASSO).toBeLessThan(5000);
  });
});

describe("landing: objeto 3D", () => {
  it("são três bolas soltas digitando e um check inteiro no fim", () => {
    const digitando = poseEm(0, 0);
    expect(digitando.traco).toEqual([0, 0]);
    expect(new Set(digitando.centros.map(([x]) => x)).size).toBe(3);

    const pronto = poseEm(1, 0);
    expect(pronto.traco).toEqual([1, 1]);
    // O vértice é o ponto mais baixo e a ponta longa, o mais alto.
    const [curta, vertice, longa] = pronto.centros.map(([, y]) => y);
    expect(vertice).toBeLessThan(curta);
    expect(longa).toBeGreaterThan(curta);
  });

  it("para de se mexer depois de formado", () => {
    expect(poseEm(1, 0.4)).toEqual(poseEm(1, 7));
  });

  it("mostra a primeira conversa já respondida a quem pede menos movimento", () => {
    expect(ROTEIRO[PASSO_PARADO].estado).toBe("pronto");
    expect(conversaDo(PASSO_PARADO).resposta).toBeTruthy();
  });
});

describe("landing: aviso de que um elemento está na tela", () => {
  it("fica com o último, quando o navegador entrega vários de uma vez", () => {
    const entregas: ((avisos: { isIntersecting: boolean }[]) => void)[] = [];
    vi.stubGlobal("IntersectionObserver", function (aoMudar: (typeof entregas)[number]) {
      entregas.push(aoMudar);
      return { observe() {}, disconnect() {} };
    });
    const vistos: boolean[] = [];
    observaTela({} as Element, ({ isIntersecting }) => vistos.push(isIntersecting));
    vi.unstubAllGlobals();

    entregas[0]([{ isIntersecting: false }, { isIntersecting: true }]);
    entregas[0]([{ isIntersecting: true }, { isIntersecting: false }]);
    expect(vistos).toEqual([true, false]);
  });
});
