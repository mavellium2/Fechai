# team

Pessoas da clínica: convite, papel, permissões, desativação e exclusão. Telas e limites em [Equipe e unidades](../../../docs/plataforma/configuracoes/equipe-e-unidades.md).

- `members.ts`: fonte única de quem é da equipe. `teamMemberWhere` traz só quem atende. `teamWhere` inclui os desativados e serve à tela Equipe.
- `manage.ts`: mudança de papel, permissões, desativação e exclusão, com as travas.
- `invitations.ts`, `create.ts`: convite por e-mail (72 h, uso único, só o hash no banco) e cadastro direto com senha temporária.
- `links.ts`: o que está preso a uma pessoa e impede a exclusão. Modelo novo que aponte para `User` entra aqui.

Ninguém muda o próprio papel, Admin não mexe em Dono e a conta nunca fica sem Dono ativo. A permissão de cada action é conferida na action.
