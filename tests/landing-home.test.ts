import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  FRASE_TESTE,
  PASSOS,
  PERGUNTAS,
  PLANOS_PAGOS,
  TESTE,
} from "@/app/(marketing)/_components/content";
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
