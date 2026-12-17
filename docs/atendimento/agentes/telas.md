# Agentes — Telas

| Rota | Componentes e controles |
|---|---|
| `/agentes` | `AgentDirectory` mostra cards, busca local, criação, importação, status real e último agente acessado. |
| `/agentes/[id]` | `AgentWizard` reúne personalidade, regras, dados, conhecimento, agenda, follow-up, transferência, triagem e voz. O resumo lateral mostra configuração salva. |
| `/agentes/[id]`, cabeçalho | `AgentHeader` gerencia nome, agente principal, duplicação, exportação e exclusão conforme as permissões. |
| `/agentes/[id]`, Testar | O sandbox abre no espaço do resumo. Mostra trechos reais enviados ao contexto, instruções da persona e nomes das ferramentas chamadas. |
| `/agentes/[id]`, Conhecimento | Abre o [editor de documentos e rascunho de teste](../base-de-conhecimento/telas.md). |
| `/agentes/[id]`, Sobre ela → Recessos | [RecessSettings](../../../src/app/(dashboard)/agentes/RecessSettings.tsx) permite cadastrar, consultar, editar e cancelar [períodos](recessos.md). O resumo mostra a situação, o período atual ou seguinte, a quantidade salva e o fuso. |
| `/agentes/[id]`, CRM | `BirthdayReminderSettings` configura a data de envio, o horário, a oferta, o texto do QR Code e o modelo aprovado da Meta. Aparece em contas ativas com o CRM habilitado. |

A edição é central no desktop. No mobile, os grupos rolam horizontalmente e o teste abre sobre o editor. Toggles de habilidade e comportamento têm salvamento imediato.

[Mapa da interface](../../../src/app/(dashboard)/agentes/README.md)

**Transferência** (`HandoffSettings`): "Enquanto aguarda alguém da equipe, a IA" escolhe entre continuar respondendo (padrão) e pausar até alguém usar Reativar agente em Conversas. O aviso ao grupo fica abaixo, com o exemplo do que a equipe recebe. Com só a Meta conectada, a tela explica que o grupo exige o QR e que o transbordo continua no Fechai.

**Mensagem de lembrete para aniversariantes** começa desligada. A pessoa escolhe o dia do aniversário ou uma quantidade de dias antes ou depois, e informa o horário. O padrão é o próprio dia às 09:00.

A oferta é opcional e aceita texto como “10% de desconto na limpeza”. Use `{{nome}}` e `{{desconto}}` para definir onde cada informação entra no texto do QR Code. Quando o texto não inclui `{{desconto}}`, a oferta aparece no final. Na Meta, selecione um modelo de texto aprovado com até duas variáveis e indique o conteúdo de cada uma. O modelo precisa receber a oferta em uma variável ou já trazê-la no texto aprovado. O botão **Salvar alterações** grava toda a configuração, inclusive a confirmação de autorização para envio pela Meta.
