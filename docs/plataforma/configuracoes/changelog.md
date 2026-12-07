# Configurações — Histórico

## 2026-12-07 — Histórico de auditoria da clínica

Configurações ganhou a seção **Histórico**, com eventos da conta e os acessos do suporte identificados. Os filtros valem para a tela e o CSV. [Histórico da clínica](../../administracao/logs/historico-clinica.md)

## 2026-12-04 — Equipe em tabela, ficha da pessoa e exclusão

A lista virou tabela (Cargo e Acesso em colunas separadas; “papel” passou a se chamar “cargo” na tela) e a edição foi para um modal. Desativar quem tem atendimento ou tarefa aberta no CRM agora pede quem assume (antes as conversas voltavam para a fila). Passou a existir a exclusão de usuário sem nenhum vínculo.

## 2026-12-04 — Adicionar usuário

O botão “Adicionar pessoa”, no topo da Equipe, abre um modal para criar o usuário com senha temporária ou convidar por e-mail (o convite deixou de ter cartão próprio). Quem é criado troca a senha no primeiro acesso (`/trocar-senha`, `User.mustChangePassword`). Schema novo: `db push` + `generate` nos dois processos.

## 2026-12-04 — Permissões por pessoa

A tela Equipe mostra foto, permissões de cada pessoa e um modal com a tabela do que cada papel faz, aberto por “Entenda os papéis” ou pela etiqueta do papel. Dono e Admin podem liberar permissões extras (`User.extraPermissions`). Schema novo: `db push` + `generate` nos dois processos.

## 2026-12-04 — Unidades em tela própria

Unidades saiu de Equipe e ganhou item no menu e rota (`/configuracoes/unidades`), com a mesma permissão. Regras não mudaram.

## 2026-12-04 — Foto de perfil

A pessoa troca ou remove a própria foto no Perfil (`User.avatarUrl`). O navegador recorta em quadrado de até 512 px; o servidor aceita JPG, PNG ou WebP de até 1 MB pelo conteúdo do arquivo, guarda na CDN em `avatars/<conta>/` e apaga a anterior. Fora de produção e sem CDN, a imagem fica no próprio banco. Schema novo: `db push` + `generate` nos dois processos.

## 2026-12-04 — Menu lateral e seções

A tela deixou de empilhar cartões em duas colunas e passou a ter menu lateral agrupado com um painel por seção. Regras e actions não mudaram. Cada assunto virou um cartão, em duas colunas nas telas largas, e as ações usam o botão discreto (`variant="soft"`), sem laranja cheio. O tema claro ganhou fundo levemente colorido (teste, em `tenant-shell.css`).

## 2026-12-02 — Guia de equipe e unidades

Regras de membros, permissões, sessão, convites, isolamento e unidades passaram do `AGENTS.md` para o [guia da área](equipe-e-unidades.md).

## 2026-11-25 — Números bloqueados em Configurações

A lista de números bloqueados saiu de `/integracoes` e foi para `/configuracoes` (`WhatsappBlocklist`). A regra não mudou: `WhatsappBlockedNumber` é da conta, então vale para todos os agentes e para os dois números (QR e Meta). As actions continuam em `integracoes/actions.ts` e revalidam as duas páginas.

## 2026-11-24 — WhatsApp da equipe

O CRM-05 acrescenta o card **Seu WhatsApp na equipe**. A pessoa confirma o próprio número mandando `#vincular CÓDIGO` para o WhatsApp da clínica, o que liga quem escreve no grupo de transbordo ao usuário do Fechai.

## 2026-11-23 — Guia por funcionalidade

Incluído o mapa de domínio, telas, consultas, ações e padrões desta área.
