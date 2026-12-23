# Perfil do negócio

Guarda os fatos da empresa uma só vez, na conta, para que todos os agentes leiam de lá em vez de cada um ter a sua cópia.

| Aspecto | Onde |
| --- | --- |
| Tabela | `AgentProfile` (uma linha por conta) |
| Código | [Contrato](../../../src/modules/business-profile/types.ts), [leitura e gravação](../../../src/modules/business-profile/service.ts), [migração](../../../src/modules/business-profile/migrate.ts) |
| Desenho | [Roteiro de entrada, fase 2](../../SDD/roteiro-de-entrada.md#onde-fica-cada-informação) |

## Para mexer neste módulo, saiba que

- Os fatos são cinco: endereço, serviços com valor em centavos, formas de pagamento, convênios e horário da empresa. Endereço, serviços e horário ficam em colunas; pagamento e convênios, em `nicheFields`.
- `systems`, `team`, `operation`, `goals` e `notes` existem como colunas Json vazias. O Fluxo A passa a preenchê-las na fase 4.
- A gravação passa por `setProfileField`: valida, deixa a trilha em `AgentProfileChange` e respeita o que o cliente editou à mão. Se um campo estiver protegido, a gravação devolve `ok: false` com a mensagem.
- Origem dos fatos na ficha: dono e migração entram como `form`, assistente como `chat` e material (site ou arquivo) como `fonte`, "a confirmar". Só o dono esvazia um campo.
- Todo acesso filtra por `tenantId`. Agentes arquivados não entram em `agentsReadingProfile`.

## Contas existentes

`scripts/migra-perfil-do-negocio.ts` monta o Perfil com o que o agente principal já tem: a config da ação `business_info` e o expediente da agenda (`schedule_meeting`, do primeiro ao último horário de cada dia, sem as pausas).

```bash
npx tsx scripts/migra-perfil-do-negocio.ts            # simula
npx tsx scripts/migra-perfil-do-negocio.ts --apply    # grava
npx tsx scripts/migra-perfil-do-negocio.ts --tenant <id>
```

- Só preenche o que o Perfil ainda não tem ou ainda está a confirmar. Nunca sobrescreve campo confirmado e não apaga nada do agente.
- O log traz contagens por conta, nunca valores.
- Pode rodar de novo sem duplicar.

## Referências

- [Cadastro e onboarding](../contas/_index.md)
- [Ambientes e deploy](../ambientes/_index.md): mudança de schema exige `db push` e `prisma generate` para web e worker.
