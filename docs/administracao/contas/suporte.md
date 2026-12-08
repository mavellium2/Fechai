# Acesso de suporte

Em **Clientes** ou **Usuários**, o superadmin informa o chamado e a finalidade para abrir uma consulta técnica a uma conta ativa. Use o motivo para explicar o diagnóstico e mantenha dados de pacientes no canal autorizado da clínica.

O acesso dura até 30 minutos e abre `/admin/suporte` em modo somente leitura, com indicadores técnicos de plano, equipe, unidades e conexões. Essa sessão mantém a identidade do superadmin. As guardas do painel da clínica continuam exigindo uma sessão da própria conta.

- A abertura exige registro na trilha e liga o prazo, a conta e o ator ao mesmo acesso. A saída grava um evento separado e limpa o cookie. A consulta confere expiração, conta ativa e encerramento a cada carregamento.
- O Dono tem o aviso no painel e recebe um aviso transacional por e-mail quando o provedor está disponível. O histórico da conta mostra o início, o encerramento, o chamado e o motivo com o rótulo **Suporte Mavellium**. Falha de envio fica registrada no painel administrativo.
- O painel administrativo exige sessão com TOTP confirmado (SEG-12). Acesso a conversas e áudios mediante aprovação da clínica e elevação de escrita seguem pendentes no SEG-19.

A validação em homologação deve usar uma conta sintética e conferir recebimento do aviso, isolamento da conta, validade e recusa de acesso às rotas do painel da clínica. [Histórico da clínica](../logs/historico-clinica.md)
