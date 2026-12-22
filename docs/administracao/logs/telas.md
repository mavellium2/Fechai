# Logs de auditoria — Telas

- A trilha oferece filtros e detalhe do evento. O controle de reversão depende do catálogo, da presença de uma reversão vinculada ou da marca de reversão legada.
- Eventos do CRM e do transbordo mostram quem é o lead na linha e no campo **Lead** do detalhe: nome atual e os quatro últimos dígitos do telefone, ou **Contato sem nome**. Se o cadastro não existe mais, a tela diz isso. A busca da trilha não procura por esse nome.
- A lista agrupa os eventos por dia, no fuso do painel. A linha inteira abre o detalhe.
- **Bloquear IP** aparece na linha das falhas ao entrar e, nos outros eventos de acesso, no detalhe (`canBlockIp` em `LogItem`). A aba IPs bloqueados mostra a situação e permite desbloquear.
