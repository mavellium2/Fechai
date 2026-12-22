# contacts

Ficha da pessoa: dados pessoais, histórico, relacionamentos, notas e pedidos de privacidade. Telas em [Contatos](../../../docs/atendimento/contatos/_index.md).

## Arquivos

- `profile.ts`: o perfil, dentro da conta e das unidades de quem olha. Devolve `null` para contato inexistente, de teste ou fora do recorte.
- `history.ts`, `situation.ts`, `status.ts`: linha do tempo e situação da pessoa. Cálculo puro.
- `personal.ts`, `personal-service.ts`, `address.ts`, `said-address.ts`: formulário e endereço.
- `relationship.ts`, `relationship-shape.ts`, `notes.ts`: responsável, origem informada, pessoas ligadas e notas.
- `opt-out.ts`: filtro `optedOutLead`, de quem não recebe disparo, pesquisa nem follow-up. Combine sempre com `tenantId`.
- `privacy-*.ts`: exportação e exclusão dos dados de um contato. Regras em [Privacidade](../../../docs/plataforma/privacidade/_index.md).

## Regras

- Nome e variáveis só mudam por `editContactProfile`, no `crm`, que tem as travas.
- A origem comprovada pelo sistema nunca é sobrescrita pela informada.
- `privacy-erasure.ts` apaga dados. Leia o guia de privacidade antes de alterar.
