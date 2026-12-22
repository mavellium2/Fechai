# Configurações do admin

Reúne, em um item do menu, a verificação em duas etapas do superadmin, os modelos de IA e o histórico de atividades.

| Aspecto | Onde |
| --- | --- |
| Entrada | `/admin/configuracoes`, que abre a primeira seção |
| Acesso | Superadmin. A sessão de suporte não entra. |
| Código | [Moldura e seções](../../../src/app/(admin)/admin/configuracoes) |

## Seções

| Seção | Rota | Guia |
| --- | --- | --- |
| Verificação em duas etapas | `/admin/configuracoes/seguranca` | [Autenticação](../../plataforma/autenticacao/telas.md) |
| Modelos de IA | `/admin/configuracoes/modelos-de-ia` | [Provedores, modelos e credenciais](../ia/_index.md) |
| Histórico de atividades | `/admin/configuracoes/historico` | [Auditoria, reversão e bloqueio de IP](../logs/_index.md) |

## Para mexer neste módulo, saiba que

- O menu lê `sections.ts` e fica ao lado do conteúdo, ou em uma faixa no topo quando falta espaço. Uma seção nova entra ali, com nome completo e curto, e ganha uma pasta com a própria página e a própria guarda `requireSuperadmin()`.
- O `h1` fica no layout. Cada seção usa `SettingsSectionHeader`. As abas dentro de uma seção usam `SectionTabs` (sublinhado). `FilterTabs` fica para filtros de lista.
- As telas se ajustam ao espaço do conteúdo (`@container` no layout), porque o menu do painel aberto ou recolhido muda a largura disponível. Use `@2xl:` e semelhantes no lugar de `lg:`.
- A seção de verificação reutiliza os componentes e as ações de `/configuracoes/seguranca`. Essa rota continua fora do painel porque atende a ativação exigida durante o login.
- Ativar ou desativar a verificação encerra as sessões. A tela mostra os códigos de recuperação na resposta da ação, por isso ela não revalida nem redireciona.
- `/admin/ia` e `/admin/logs` redirecionam para os endereços novos e mantêm os filtros da URL (`next.config.ts`).

## Mudanças

- **2026-12-22** Área criada. IA passou a se chamar **Modelos de IA** e Logs passou a se chamar **Histórico de atividades**.
