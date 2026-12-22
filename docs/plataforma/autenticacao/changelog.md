# Autenticação — Histórico

## 2026-12-09 — Aviso no reenvio do link

Um reenvio recusado em `/esqueci-senha` voltava ao formulário. Agora o aviso aparece na própria tela de confirmação. O guia técnico também deixou de dizer que trocar a senha mantém as sessões abertas.

## 2026-12-09 — Retorno à página pedida

O login ignorava `?callbackUrl=` e levava sempre ao painel. Agora volta para a página pedida, com os filtros da URL, aceitando apenas caminhos internos.

## 2026-12-08 — Verificação em duas etapas (SEG-12)

Login por senha e pelo Google passou a exigir o segundo fator quando configurado. A ativação é obrigatória para superadmins e pode ser exigida pelo Dono para a equipe.

## 2026-11-23 — Guia por funcionalidade

Incluído o mapa de domínio, telas, consultas, ações e padrões desta área.
