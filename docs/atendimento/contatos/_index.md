# Contatos

Lista os leads das unidades que a pessoa pode atender ou consultar e permite iniciar ou continuar conversas pelo WhatsApp.

| Aspecto | Onde |
| --- | --- |
| Entrada | `/contatos` |
| Acesso | `conversas:ver` para consultar e `conversas:atender` para escrever. As permissões e as unidades vêm da sessão. |
| Código | [Página e ações](../../../src/app/\(dashboard\)/contatos) |

## Arquivos desta pasta

- [Modelos e regras de negócio](domain.md)
- [Rotas, componentes e operação](telas.md)
- [Leituras e filtros](queries.md)
- [Escritas e validação](actions.md)
- [Padrões de implementação](patterns.md)
- [Mudanças documentadas](changelog.md)

## Para mexer neste módulo, saiba que

- Nome e telefone pertencem ao `Lead`. O mesmo telefone pode existir em contas diferentes.
- Contatos e conversas sem um número de WhatsApp vinculado pertencem à unidade principal. O cadastro manual exige acesso a essa unidade.
- O envio manual usa o canal atribuído à conversa e pausa a IA naquela conversa.

## Referências

- [Conversas](../conversas/_index.md)
- [WhatsApp](../../operacao/whatsapp/_index.md)
- [CRM](../../painel/crm/_index.md)
