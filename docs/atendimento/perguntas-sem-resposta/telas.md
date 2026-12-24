# Perguntas sem resposta — Telas

## `/perguntas`

- Abas **Na fila**, **Respondidas** e **Descartadas** com totais. Indicadores de fila, tempo de aprovação e respondidas, mais a tendência mensal.
- `GapCard` mostra assunto, número de recorrências, trecho e estado da retomada. Quem pode responder consegue salvar rascunho, aprovar, descartar e decidir se envia a resposta.
- **Regra e avisos** configura continuar o atendimento ou transferir, canais de aviso e resumo diário.

## `/admin/perguntas`

- Segue o [padrão de lista e detalhe](../../plataforma/interface/_index.md#lista-e-detalhe-no-admin) da tela de agentes.
- **Lista:** um bloco por empresa, com quem responde, o total na fila e até cinco perguntas mascaradas. Busca por pergunta, empresa ou agente (nas perguntas listadas), ordenação e os filtros **Todas**, **Com perguntas** e **Mavellium responde**. Abre em **Com perguntas** quando há alguma.
- **Fila da empresa** (`?conta=<id>&status=`): abas **Na fila**, **Respondidas** e **Descartadas**, e `RespondersControl` no cabeçalho. Clicar em uma pergunta da lista leva direto a ela.
- A fila aparece para toda conta. Onde só a clínica responde, a Mavellium lê sem os botões.
- Dados da conversa são mascarados e o card fica sem link para a conversa. A mesma apresentação vale para personificação em `/perguntas`.

[Página da conta](../../../src/app/(dashboard)/perguntas/page.tsx) · [Página do admin](../../../src/app/(admin)/admin/perguntas/page.tsx)
