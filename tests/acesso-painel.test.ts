import { describe, expect, it } from "vitest";
import { CAMPOS, type Quadro } from "@/app/(marketing)/_components/blocos/blocos";
import { CHAVES, SEGMENTOS } from "@/app/(marketing)/_home/jornada/segmentos";
import { desenhoDe, falasDe } from "@/app/(auth)/_components/palco/cenas";
import { doMes } from "@/app/(auth)/_components/palco/desenhos/agenda";
import { COLUNAS, mesmoLugar, realoca, type Desenho, type Lugar } from "@/app/(auth)/_components/palco/desenhos/base";
import { doCheck } from "@/app/(auth)/_components/palco/desenhos/check";
import { doQuadro } from "@/app/(auth)/_components/palco/desenhos/crm";
import { doAtendente } from "@/app/(auth)/_components/palco/desenhos/equipe";
import { daLista } from "@/app/(auth)/_components/palco/desenhos/lista";
import { daHora } from "@/app/(auth)/_components/palco/desenhos/relogio";
import { criaElenco, PECAS } from "@/app/(auth)/_components/palco/elenco";
import { IMPRESSOS, rotuloDe } from "@/app/(auth)/_components/palco/impressos";
import { CENAS, PASSOS, primeiroPasso, ultimoPasso } from "@/app/(auth)/_components/palco/roteiro";
import { ladosDe } from "./helpers/quadro-de-blocos";

type Elenco = ReturnType<typeof criaElenco>;
const DT = 1 / 60;

const dois = (numero: number) => String(numero).padStart(2, "0");
const HORAS = Array.from({ length: 24 * 60 }, (_, i) => `${dois(Math.floor(i / 60))}:${dois(i % 60)}`);
const chave = ({ x, y, z }: Pick<Lugar, "x" | "y" | "z">) => [x, y, z].map((n) => n.toFixed(2)).join(" ");
const chaves = (lugares: Lugar[]) => [...new Set(lugares.map(chave))].sort();
const corais = ({ lugares }: Desenho) => lugares.filter(({ coral }) => coral);

const AGORA = { hora: "21:47", dia: "2026-12-28", conversa: SEGMENTOS.clinica };
/** Todos os desenhos do roteiro, na ordem em que aparecem. */
const ATOS = PASSOS.map((passo) => ({ nome: `${passo.chave} ${passo.ato}`, passo, desenho: desenhoDe(passo, AGORA) }));

const MEDIDAS = ["x", "y", "z", "largura", "altura", "fundo", "coral", "rotulo"] as const;
type Lido = Pick<Lugar, (typeof MEDIDAS)[number]>;
const igual = (a: Lido, b: Lido) => MEDIDAS.every((nome) => Math.abs(a[nome] - b[nome]) < 0.01);

/** Os blocos de um quadro, lidos do que vai para a placa de vídeo. */
const lidos = ({ blocos, total }: Quadro): Lido[] =>
  Array.from({ length: total }, (_, i) => {
    const [x, meio, z, largura, altura, fundo, coral, , , impresso] = blocos.subarray(i * CAMPOS, (i + 1) * CAMPOS);
    return { x, y: meio - altura, z, largura: 2 * largura, altura: 2 * altura, fundo: 2 * fundo, coral, rotulo: Math.floor(impresso) };
  });

/** O que não bate com o desenho: bloco fora de lugar ou lugar sem bloco. */
function sobras(quadro: Quadro, { lugares }: Desenho) {
  const blocos = lidos(quadro);
  return [
    ...blocos.filter((bloco) => !lugares.some((lugar) => igual(bloco, lugar))),
    ...lugares.filter((lugar) => !blocos.some((bloco) => igual(bloco, lugar))),
  ];
}

/** Roda até parar e devolve quanto demorou, com o último quadro. */
function ateParar(elenco: Elenco, limite = 10) {
  for (let passos = 1; passos * DT < limite; passos++) {
    const quadro = elenco.anda(DT);
    if (!quadro.segue) return { segundos: passos * DT, quadro };
  }
  throw new Error("não parou");
}

function em(desenho: Desenho) {
  const elenco = criaElenco();
  elenco.forma(desenho);
  ateParar(elenco);
  return elenco;
}

describe("painel de acesso: os desenhos", () => {
  it("cabem nos mesmos blocos, um por lugar, e só usam o que está na folha de impressos", () => {
    for (const { nome, desenho } of [...ATOS, { nome: "check", desenho: doCheck() }]) {
      const { lugares } = desenho;
      expect(lugares.length, nome).toBeLessThanOrEqual(PECAS);
      expect(chaves(lugares), nome).toHaveLength(lugares.length);
      expect(lugares.every(({ y }) => y >= 0), nome).toBe(true);
      expect(lugares.every(({ rotulo }) => rotulo <= IMPRESSOS.length), nome).toBe(true);
      expect(lugares.every(({ coluna }) => coluna >= 0 && coluna < COLUNAS), nome).toBe(true);
    }
  });

  it("mostra cada hora do dia de um jeito, com os dois-pontos em coral", () => {
    for (const hora of HORAS) {
      const desenho = daHora(hora);
      expect(chaves(desenho.lugares), hora).toHaveLength(desenho.lugares.length);
      expect(corais(desenho), hora).toHaveLength(2);
    }
    expect(new Set(HORAS.map((hora) => chaves(daHora(hora).lugares).join())).size).toBe(HORAS.length);
  });

  it("completa a hora seguinte sem mexer em quem já está no lugar", () => {
    const primeira = daHora(HORAS[0]).lugares;
    let atuais = Array.from({ length: PECAS }, (_, i) => primeira[i % primeira.length]);
    for (const hora of [...HORAS.slice(1), HORAS[0]]) {
      const novos = daHora(hora).lugares;
      const destinos = realoca(atuais, novos);
      expect(destinos).toHaveLength(PECAS);
      expect(chaves(destinos), hora).toEqual(chaves(novos));
      const quietos = atuais.filter((atual, i) => mesmoLugar(atual, destinos[i]));
      expect(chaves(quietos), hora).toEqual(chaves(novos.filter((novo) => atuais.some((atual) => mesmoLugar(atual, novo)))));
      atuais = destinos;
    }
  });

  it("monta o mês de amanhã com os dias de verdade", () => {
    // Quatro anos, com um bissexto no meio.
    for (let dia = new Date(2026, 0, 1); dia.getFullYear() < 2030; dia.setDate(dia.getDate() + 1)) {
      const hoje = `${dia.getFullYear()}-${dia.getMonth() + 1}-${dia.getDate()}`;
      const amanha = new Date(dia.getFullYear(), dia.getMonth(), dia.getDate() + 1);
      const desenho = doMes(hoje, true);
      const ultimo = new Date(amanha.getFullYear(), amanha.getMonth() + 1, 0).getDate();
      expect(desenho.lugares, hoje).toHaveLength(7 + ultimo);
      const [marcado, ...outros] = corais(desenho);
      expect(outros, hoje).toHaveLength(0);
      expect(marcado.rotulo, hoje).toBe(rotuloDe(amanha.getDate()));
      // Cada dia embaixo do seu dia da semana.
      const semana = desenho.lugares.slice(0, 7);
      expect(semana[amanha.getDay()].x, hoje).toBe(marcado.x);
      expect(corais(doMes(hoje, false)), hoje).toHaveLength(0);
    }
  });

  it("leva só o contato da vez pelas etapas do CRM, sem mexer a câmera", () => {
    const etapas = [0, 1, 2, 3].map((etapa) => doQuadro("Duda", etapa));
    const colunas = etapas.map((desenho) => corais(desenho).map(({ quem, x }) => [quem, x]));
    expect(colunas.map((daVez) => daVez.map(([quem]) => quem))).toEqual([["Duda"], ["Duda"], ["Duda"], ["Duda"]]);
    const x = colunas.map(([[, onde]]) => Number(onde));
    expect([...x].sort((a, b) => a - b)).toEqual(x);
    expect(new Set(x).size).toBe(4);
    for (const { caixa, lugares } of etapas) {
      expect(caixa).toEqual(etapas[0].caixa);
      const outros = etapas[0].lugares.filter(({ coral }) => !coral);
      expect(outros.every((outro) => lugares.some((lugar) => mesmoLugar(lugar, outro)))).toBe(true);
    }
  });

  it("acena só com a mão", () => {
    const [parada, acenando] = [doAtendente("Camila", 0), doAtendente("Camila", 1)];
    const mudaram = parada.lugares.filter((lugar, i) => !mesmoLugar(lugar, acenando.lugares[i]));
    expect(mudaram.map(({ quem }) => quem)).toEqual(["mao"]);
  });

  it("entrega a mensagem à lista inteira e pinta quem respondeu, sem tirar ninguém do lugar", () => {
    const antes = daLista({ entregue: false, respostas: 0 });
    for (const respostas of [0, 3, 6]) {
      const depois = daLista({ entregue: true, respostas });
      expect(chaves(depois.lugares)).toEqual(chaves(antes.lugares));
      expect(depois.lugares.filter(({ rotulo }) => rotulo === rotuloDe("entregue"))).toHaveLength(36);
      // Cabeça e corpo.
      expect(corais(depois)).toHaveLength(2 * respostas);
    }
  });

  it("tem impresso o nome de todo mundo que aparece", () => {
    for (const { contato, atendente } of CHAVES.map((qual) => SEGMENTOS[qual])) {
      expect(doQuadro(contato, 0).lugares.every(({ rotulo }) => rotulo > 0), contato).toBe(true);
      expect(doAtendente(atendente, 0).lugares[0].rotulo, atendente).toBe(rotuloDe(atendente));
      expect(rotuloDe(atendente), atendente).toBeGreaterThan(0);
    }
  });
});

describe("painel de acesso: o roteiro", () => {
  it("passa por todas as cenas em menos de quarenta segundos", () => {
    expect(CENAS.map(({ nome }) => nome)).toEqual(["Agente", "Agenda", "CRM", "Equipe", "Disparos"]);
    expect(PASSOS.reduce((soma, { ms }) => soma + ms, 0)).toBeLessThan(40_000);
    CENAS.forEach((_, cena) => {
      expect(PASSOS[primeiroPasso(cena)]).toMatchObject({ cena, ato: 0 });
      expect(PASSOS[ultimoPasso(cena)]).toMatchObject({ cena, ato: CENAS[cena].tempos.length - 1 });
    });
  });

  it("conta a cena inteira no último ato, que é o que vê quem pediu menos movimento", () => {
    for (const segmento of CHAVES.map((qual) => SEGMENTOS[qual])) {
      CENAS.forEach((_, cena) => {
        const falas = PASSOS.filter((passo) => passo.cena === cena).map((passo) => falasDe(passo, segmento));
        const total = falas.map(({ alto, baixo }) => alto.length + baixo.length);
        expect(total.at(-1)).toBe(Math.max(...total));
        for (const { alto, baixo } of falas) {
          const textos = [...alto, ...baixo].map(({ texto }) => texto);
          expect(textos.every(Boolean)).toBe(true);
          expect(new Set(textos).size).toBe(textos.length);
        }
      });
    }
  });
});

describe("painel de acesso: os movimentos", () => {
  it("abre em menos de dois segundos e meio e fica parado na hora certa", () => {
    const elenco = criaElenco();
    elenco.forma(daHora("21:47"));
    const { segundos, quadro } = ateParar(elenco);
    expect(segundos).toBeLessThan(2.5);
    expect(sobras(quadro, daHora("21:47"))).toEqual([]);
  });

  it("vira o minuto em pouco mais de um segundo", () => {
    for (const [antes, depois] of [["15:24", "15:25"], ["09:59", "10:00"], ["23:59", "00:00"]]) {
      const elenco = em(daHora(antes));
      elenco.forma(daHora(depois));
      const { segundos, quadro } = ateParar(elenco);
      expect(segundos, depois).toBeLessThan(1.2);
      expect(sobras(quadro, daHora(depois)), depois).toEqual([]);
    }
  });

  it("termina cada desenho antes de o ato seguinte começar", () => {
    const elenco = em(ATOS[0].desenho);
    for (const { nome, passo, desenho } of [...ATOS, ATOS[0]]) {
      elenco.forma(desenho);
      let quadro = elenco.anda(0);
      for (let i = 0; i * DT < passo.ms / 1000; i++) quadro = elenco.anda(DT);
      // No aceno, a mão volta antes de chegar: é o que deixa o gesto solto.
      const acenando = passo.chave === "equipe" && passo.ato > 0 && passo.ms < 1000;
      if (!acenando) expect(sobras(quadro, desenho), nome).toEqual([]);
    }
  });

  it("vai de qualquer cena a qualquer outra, que é o que a aba faz", () => {
    for (const de of CENAS.keys()) {
      for (const para of CENAS.keys()) {
        const alvo = ATOS[primeiroPasso(para)].desenho;
        const elenco = em(ATOS[ultimoPasso(de)].desenho);
        elenco.forma(alvo);
        const { segundos, quadro } = ateParar(elenco);
        expect(sobras(quadro, alvo), `${de} para ${para}`).toEqual([]);
        expect(segundos, `${de} para ${para}`).toBeLessThan(2.5);
      }
    }
  });

  it("troca de cena no meio de outra troca sem perder ninguém", () => {
    const elenco = em(ATOS[0].desenho);
    for (const cena of [1, 3, 2, 4, 0, 3, 4, 1]) {
      elenco.forma(ATOS[ultimoPasso(cena)].desenho);
      for (let i = 0; i < 12; i++) elenco.anda(DT);
    }
    expect(sobras(ateParar(elenco).quadro, ATOS[ultimoPasso(1)].desenho)).toEqual([]);
  });

  it("move um bloco só no aceno e no cartão que muda de etapa", () => {
    const [equipe, crm] = [primeiroPasso(3), primeiroPasso(2)];
    for (const [i, quantos] of [[equipe, 1], [equipe + 1, 1], [ultimoPasso(3) - 1, 1], [crm + 1, 1], [crm + 2, 1]]) {
      const elenco = em(ATOS[i].desenho);
      elenco.forma(ATOS[i + 1].desenho);
      const parados = lidos(elenco.anda(0));
      for (let passos = 0; passos < 15; passos++) elenco.anda(DT);
      const agora = lidos(elenco.anda(DT));
      const lugares = new Set(agora.filter((bloco, n) => !igual(bloco, parados[n])).map(chave));
      expect(lugares.size, ATOS[i + 1].nome).toBe(quantos);
    }
  });

  it("acena sem sair do plano da mão", () => {
    const elenco = em(doAtendente("Camila", 0));
    const mao = doAtendente("Camila", 0).lugares.find(({ quem }) => quem === "mao");
    for (const lado of [1, -1, 1, -1, 0]) {
      elenco.forma(doAtendente("Camila", lado));
      for (let i = 0; i < 27; i++) {
        const blocos = lidos(elenco.anda(DT));
        expect(blocos.some(({ x, z }) => z === Math.fround(mao!.z) && Math.abs(x - mao!.x) <= 0.51)).toBe(true);
        expect(Math.max(...blocos.map(({ z }) => z))).toBeLessThan(1.6);
      }
    }
  });

  it("cai já no desenho certo quando a aba foi aberta em segundo plano", () => {
    const elenco = criaElenco();
    elenco.forma(daHora("15:24"));
    elenco.forma(daHora("15:31"));
    // Só quem é o primeiro da fila já saiu do alto.
    expect(elenco.anda(DT).total).toBeLessThan(PECAS / 4);
    expect(sobras(ateParar(elenco).quadro, daHora("15:31"))).toEqual([]);
  });

  it("dá um pulo por tecla e volta ao lugar, em qualquer cena", () => {
    for (const { nome, desenho } of ATOS) {
      const elenco = em(desenho);
      for (let tecla = 0; tecla < COLUNAS + 3; tecla++) elenco.tecla();
      expect(sobras(elenco.anda(0.1), desenho), nome).not.toEqual([]);
      const { segundos, quadro } = ateParar(elenco);
      expect(segundos, nome).toBeLessThan(0.6);
      expect(sobras(quadro, desenho), nome).toEqual([]);
    }
  });

  it("ondula só enquanto espera e treme só quando a espera dá errado", () => {
    const elenco = em(daHora("21:47"));
    elenco.avisa("espera");
    expect(() => ateParar(elenco, 20)).toThrow("não parou");
    elenco.avisa("erro");
    const { segundos, quadro } = ateParar(elenco);
    expect(segundos).toBeLessThan(1.2);
    expect(sobras(quadro, daHora("21:47"))).toEqual([]);

    // Erro que já veio na abertura da página não é novidade.
    const parado = em(daHora("21:47"));
    parado.avisa("erro");
    expect(parado.anda(DT).segue).toBe(false);
  });

  it("vira o check a partir de qualquer cena e volta para ela", () => {
    for (const { nome, desenho } of ATOS) {
      const elenco = em(desenho);
      elenco.forma(doCheck());
      const { segundos, quadro } = ateParar(elenco);
      expect(segundos, nome).toBeLessThan(2.5);
      expect(sobras(quadro, doCheck()), nome).toEqual([]);
      elenco.forma(desenho);
      expect(sobras(ateParar(elenco).quadro, desenho), nome).toEqual([]);
    }
  });

  it("troca sem voar para quem pediu menos movimento", () => {
    const elenco = criaElenco();
    for (const { nome, desenho } of ATOS) {
      elenco.forma(desenho);
      elenco.salta();
      const quadro = elenco.anda(DT);
      expect(quadro.segue, nome).toBe(false);
      expect(sobras(quadro, desenho), nome).toEqual([]);
    }
  });
});

describe("painel de acesso: os lados do painel", () => {
  // Largura, altura e respiro do painel em telas de 1024, 1366 e 1920 px, baixas e altas.
  it.each([[524, 768, 46], [699, 650, 39], [983, 853, 51], [983, 1080, 56]])(
    "nada passa deles em %i x %i",
    (largura, altura, respiro) => {
      const elenco = criaElenco();
      elenco.cabe({ x0: respiro / largura, y0: 0.18, x1: 1 - respiro / largura, y1: 0.58 }, 0.06);
      const confere = (momento: string, segundos: number, folga: number) => {
        const lados = Array.from({ length: Math.ceil(segundos / DT) }, () => ladosDe(elenco.anda(DT), largura / altura));
        expect(Math.min(...lados.map(([a]) => a)), momento).toBeGreaterThan(folga);
        expect(Math.max(...lados.map(([, b]) => b)), momento).toBeLessThan(1 - folga);
      };
      for (const { nome, passo, desenho } of [...ATOS, ATOS[0]]) {
        elenco.forma(desenho);
        confere(nome, passo.chave === "equipe" && passo.ato ? 0.45 : 2.4, 0);
        // O shader apaga os últimos 4% de cada lado: parado, nada fica ali.
        confere(`${nome}, parado`, DT, 0.04);
      }
      elenco.tecla();
      elenco.avisa("espera");
      confere("espera", 1.5, 0);
      elenco.avisa("erro");
      confere("erro", 1, 0);
      for (const { nome, desenho } of ATOS.filter(({ passo }, i) => i === ultimoPasso(passo.cena))) {
        elenco.forma(desenho);
        confere(nome, 2.4, 0);
        elenco.forma(doCheck());
        confere(`${nome}, check`, 2.4, 0);
        confere(`${nome}, check parado`, DT, 0.04);
      }
    },
  );
});
