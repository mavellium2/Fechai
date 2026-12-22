# Autenticação — Telas

- `LoginForm` usa credenciais e consulta o freio. O botão do Google depende de `isGoogleAuthConfigured`.
- Com verificação em duas etapas, o login por senha pede o código no formulário e o Google encaminha para `/login/segundo-fator`. Ambos aceitam um código do autenticador ou um código de recuperação.
- Em `/configuracoes/seguranca`, a pessoa ativa a verificação pelo QR local ou pela chave manual, confirma um código e recebe os códigos de recuperação uma vez. A tela mostra quantos códigos restam. Quando o Dono exige a ativação, a pessoa entra nessa tela após validar senha ou Google e faz um novo login depois de cadastrar o autenticador.
- O superadmin usa a mesma tela dentro do painel, em `/admin/configuracoes/seguranca`. Com sessão aberta, `/configuracoes/seguranca` o leva para lá.
- **Desativar verificação** abre um aviso com os riscos e pede um código do aplicativo ou de recuperação. Ao confirmar, as sessões são encerradas. Se o Dono exige a verificação, a tela explica por que não é possível desativar.
- O Dono pode aplicar a exigência a toda a clínica depois de ativar a própria verificação. Pessoas sem autenticador são encaminhadas à ativação no próximo login.
- Depois de entrar (credenciais ou Google), a pessoa volta para a página pedida em `?callbackUrl=`. Só caminho interno é aceito; sem ele, o destino é o painel do papel.
- `/esqueci-senha` retorna mensagem genérica para qualquer e-mail. `/redefinir-senha/[token]` trata token inválido, vencido e usado com a mesma mensagem.
