import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { Audio, Bolha, Quadro, ordem } from "./pecas";
import type { Segmento } from "./segmentos";

type Face = (props: { s: Segmento }) => React.ReactNode;

const Conversa: Face = ({ s }) => (
  <Quadro titulo={s.contato} onde="WhatsApp">
    <Bolha hora="21:47">{s.pergunta}</Bolha>
    <Bolha minha hora="21:47" passo={0}>
      {s.resposta}
    </Bolha>
  </Quadro>
);

const Agenda: Face = ({ s }) => (
  <Quadro titulo="Sexta-feira" onde="Agenda">
    <Audio fala={s.escolha} />
    <ul>
      {["08:00", "09:00", "10:30"].map((hora, i) => (
        <li key={hora} className="flex items-center gap-3 border-t border-(--j-linha) py-1.5 first:border-t-0 lg:py-2.5">
          <span className="w-[3.25em] shrink-0 font-mono text-[0.9em] text-(--j-txt2)">{hora}</span>
          {i === 1 ? (
            <span
              data-passo=""
              style={ordem(1)}
              className="flex flex-1 items-center justify-between gap-2 rounded-control bg-iris px-3 py-1.5 font-medium text-white lg:px-4 lg:py-2.5"
            >
              {s.contato}, {s.compromisso.toLowerCase()}
              <Check size={14} aria-hidden />
            </span>
          ) : (
            <span className="px-3 py-1.5 text-(--j-txt2) lg:px-4 lg:py-2">{i === 0 ? "Ocupado" : "Livre"}</span>
          )}
        </li>
      ))}
    </ul>
  </Quadro>
);

const Lembrete: Face = ({ s }) => (
  <Quadro titulo={s.contato} onde="WhatsApp">
    <Bolha minha hora="08:00">
      {s.lembrete}
    </Bolha>
    <Bolha hora="08:04" passo={0}>
      {s.confirma}
    </Bolha>
    <p
      data-passo=""
      style={ordem(1)}
      className="mx-auto flex items-center gap-1.5 font-medium text-(--j-txt2)"
    >
      <Check size={14} strokeWidth={3} className="text-success" aria-hidden />
      Presença confirmada
    </p>
  </Quadro>
);

const Equipe: Face = ({ s }) => (
  <Quadro titulo="Equipe" onde="Grupo do WhatsApp">
    <Bolha hora="11:30">
      <span className="font-semibold">{s.contato}</span> precisa de uma pessoa: {s.resumo}
    </Bolha>
    <Bolha minha hora="11:31" passo={0}>
      <span className="font-semibold">{s.atendente}:</span> assumo
    </Bolha>
    <p data-passo="" style={ordem(1)} className="mx-auto text-center text-(--j-txt2)">
      {s.atendente} está na conversa. O agente ficou em silêncio.
    </p>
  </Quadro>
);

const Retomada: Face = ({ s }) => (
  <Quadro titulo={s.contato} onde="Sem resposta há 4 dias">
    <Bolha minha hora="10:00">
      {s.retorno}
    </Bolha>
    <Bolha hora="10:12" passo={0}>
      {s.volta}
    </Bolha>
  </Quadro>
);

/** Números inventados, e a face diz isso. */
const FUNIL = [312, 96, 71, 28];

const Resultado: Face = ({ s }) => (
  <Quadro titulo="O mês em uma tela" onde="Números de exemplo">
    <dl className="grid gap-2.5 lg:gap-5">
      {s.funil.map((rotulo, i) => (
        <div key={rotulo}>
          <dt className="flex items-baseline justify-between gap-3">
            {rotulo}
            <span className="font-mono font-medium tabular-nums">{FUNIL[i]}</span>
          </dt>
          <dd className="mt-1 h-1.5 rounded-full bg-(--j-bolha) lg:mt-1.5 lg:h-2">
            <span
              data-barra=""
              style={{ ...ordem(i), width: `${Math.max(9, (FUNIL[i] / FUNIL[0]) * 100)}%` }}
              className={cn("block h-full rounded-full", i === FUNIL.length - 1 ? "bg-signal" : "bg-iris")}
            />
          </dd>
        </div>
      ))}
    </dl>
  </Quadro>
);

/** Na mesma ordem de `MOMENTOS`. */
export const FACES: readonly Face[] = [Conversa, Agenda, Lembrete, Equipe, Retomada, Resultado];
