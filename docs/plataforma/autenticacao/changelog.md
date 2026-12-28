# Autenticação — Histórico

## 2026-12-28 — Painel ao lado do formulário refeito

- O lado direito das telas de acesso mostra cinco partes do produto em blocos 3D: agente, agenda, CRM, equipe e disparos. As cenas passam sozinhas, com abas para escolher uma e botão de pausa.
- Os blocos acompanham a digitação, o envio, o erro e a entrada. A cena não troca enquanto a pessoa digita.
- Saiu a demonstração de conversa em repetição. Ela tinha o rótulo "conversa real", mas era um exemplo, e se mexia sem parar ao lado de quem digitava a senha. O texto falava em "este cadastro" também no login.
- O formulário e as regras de entrada não mudaram.

[Painel](telas.md#painel-ao-lado-do-formulário)

## 2026-12-22 — Verificação do superadmin em Configurações

A verificação do superadmin passou a abrir dentro do painel, em [Configurações](../../administracao/configuracoes/_index.md). Os componentes acompanham o tema claro ou escuro.

## 2026-12-22 — Verificação em duas etapas opcional

Qualquer pessoa pode ativar e desativar a verificação, inclusive o superadmin, que antes era obrigado. Sem ela, o superadmin entra no painel administrativo e baixa os dados de clientes só com o primeiro fator. Quem ativou continua precisando do código. A exigência do Dono para a equipe foi mantida.

A tela passou a mostrar a situação, os passos de ativação e os códigos de recuperação restantes. A desativação ganhou um aviso de segurança e aceita código de recuperação, para quem perdeu o celular.

## 2026-12-09 — Aviso no reenvio do link

Um reenvio recusado em `/esqueci-senha` voltava ao formulário. Agora o aviso aparece na própria tela de confirmação. O guia técnico também deixou de dizer que trocar a senha mantém as sessões abertas.

## 2026-12-09 — Retorno à página pedida

O login ignorava `?callbackUrl=` e levava sempre ao painel. Agora volta para a página pedida, com os filtros da URL, aceitando apenas caminhos internos.

## 2026-12-08 — Verificação em duas etapas (SEG-12)

Login por senha e pelo Google passou a exigir o segundo fator quando configurado. A ativação é obrigatória para superadmins e pode ser exigida pelo Dono para a equipe.

## 2026-11-23 — Guia por funcionalidade

Incluído o mapa de domínio, telas, consultas, ações e padrões desta área.
