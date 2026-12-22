# Acesso de suporte

Em **Clientes** ou **Usuários**, o superadmin informa a finalidade (o chamado é opcional; sem ele, a sessão recebe um código `sessao-…` gerado) para abrir uma consulta técnica a uma conta ativa. Use o motivo para explicar o diagnóstico e mantenha dados de pacientes no canal autorizado da clínica.

O acesso dura até 30 minutos e abre o painel da clínica (a tela `/admin/suporte` foi removida em 22/12/2026); o texto a seguir sobre modo somente leitura vale só para o histórico, com indicadores técnicos de plano, equipe, unidades e conexões. A sessão mantém a identidade do superadmin e restringe o painel administrativo à área de suporte até ser encerrada.

- A abertura exige registro na trilha e liga o prazo, a conta e o ator ao mesmo acesso. A saída grava um evento separado e limpa o cookie. A consulta confere expiração, conta ativa e encerramento a cada carregamento.
- O Dono tem o aviso no painel e recebe um aviso transacional por e-mail quando o provedor está disponível. O histórico da conta mostra o início, o encerramento, o chamado e o motivo com o rótulo **Suporte Mavellium**. Falha de envio fica registrada no painel administrativo.
- O painel administrativo exige sessão com TOTP confirmado (SEG-12). O Dono recebe os pedidos de conversa em **Configurações → Acesso de suporte**, com aviso de pendência no **Início**. A exigência de aprovação vem desligada por padrão (desde 22/12/2026): com ela desligada, o suporte consulta conversas e áudios durante a sessão, sem pedido ao Dono, e tudo continua com chamado, motivo, aviso ao Dono e trilha. O Dono pode ligá-la em **Configurações → Acesso de suporte**. Para desligar nas contas já existentes, use `scripts/suporte-sem-aprovacao.sql`.
- Cada pedido vence 24 horas após a abertura. A aprovação vale para a clínica, o atendente e o chamado. O Dono pode recusá-la ou revogá-la antes do vencimento. O servidor confere a sessão e a aprovação a cada consulta ou reprodução.
- Uma segunda justificativa libera a alteração do nome da clínica até o fim da sessão. A liberação e a alteração ficam na trilha, com os nomes anterior e novo. A edição de mensagens fica fora da área de suporte.
- A exportação administrativa mantém as coleções de conversa, mensagens, atribuições e transbordos vazias quando a clínica exige aprovação. A clínica continua podendo consultar os próprios dados pelas permissões do painel.

A validação em homologação deve usar uma conta sintética e conferir recebimento do aviso, revogação durante o acesso e reprodução de áudio pelo painel. [Histórico da clínica](../logs/historico-clinica.md)

## Entrada no painel da clínica (22/12/2026)

Com o acesso de suporte aberto (motivo registrado, aviso ao Dono e trilha), o superadmin é levado ao painel da clínica e age como o Dono dela, com todas as permissões. O autor registrado continua sendo o superadmin (`actorUserId`) e um aviso fixo no topo traz o botão **Encerrar acesso**. Sem acesso aberto, o superadmin segue na área administrativa. O código fica em `supportOverlay()` de `src/lib/session.ts`.
