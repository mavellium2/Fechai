# privacy

Política de retenção de dados da conta.

- `retention-policy.ts`: lê e grava a política. Só o Dono com permissão de gerenciar a conta grava, nunca em acesso de suporte.
- `retention-preview.ts`: conta os candidatos pelo prazo. O resultado não diz o que pode ser removido.

O formato da política fica em `audit/retention-shape.ts`. A remoção roda no worker, em `retention-*.ts`. Regras em [Privacidade](../../../docs/plataforma/privacidade/_index.md). A exclusão dos dados de um contato específico fica em [`contacts`](../contacts/README.md).
