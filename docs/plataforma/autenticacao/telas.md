# Autenticação — Telas

- `LoginForm` usa credenciais e consulta o freio. O botão do Google depende de `isGoogleAuthConfigured`.
- Depois de entrar (credenciais ou Google), a pessoa volta para a página pedida em `?callbackUrl=`. Só caminho interno é aceito; sem ele, o destino é o painel do papel.
- `/esqueci-senha` retorna mensagem genérica para qualquer e-mail. `/redefinir-senha/[token]` trata token inválido, vencido e usado com a mesma mensagem.
