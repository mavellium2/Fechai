# Painel do cliente para o suporte

Em **Clientes** ou **Usuários**, o superadmin clica em **Abrir painel** (ícone de olho na lista) e entra no painel da conta, sem formulário. Um aviso fixo no topo mostra em qual conta ele está e traz o botão **Voltar ao admin**. O acesso dura até 30 minutos.

- O superadmin age com as permissões do Dono, e a trilha guarda o superadmin como autor, na conta do cliente e com a marca de personificação. A sessão vem de `requireOwner`, que lê `supportPanel` (`src/modules/admin/support-panel.ts`).
- Plano, cobrança e exclusão da conta (`conta:gerenciar`) ficam só com o Dono.
- Se a clínica exige aprovação para o suporte ver conversas, Conversas, Contatos, CRM e as listas do Início ficam fechados até o Dono aprovar. O pedido sai do botão **Pedir aprovação**, no aviso do topo, vale por 24 horas e aparece no **Início** e em **Configurações → Acesso de suporte** do Dono. A exigência vem desligada nas contas (padrão `supportConversationApprovalRequired = false`, a partir de 23/12/2026; `scripts/suporte-sem-aprovacao.sql` aplica o mesmo nas contas que já existiam) e só o Dono pode ligá-la.
- Com um painel aberto, a área administrativa volta para ele até a saída. Abrir outro painel encerra o anterior.
- A abertura exige registro na trilha. A saída grava outro evento e limpa o cookie. A cada carregamento o servidor confere prazo, conta ativa e encerramento.
- O Dono recebe um aviso por e-mail quando o provedor está disponível, e o painel mostra o último acesso. Falha de envio fica registrada no histórico administrativo.
- A exportação administrativa mantém as coleções de conversa, mensagens, atribuições e transbordos vazias quando a clínica exige aprovação.

O acesso registra o motivo fixo "Acesso aberto pelo painel administrativo." e o código `painel` no lugar do chamado. Registros antigos continuam mostrando o chamado e o motivo informados. [Histórico da clínica](../logs/historico-clinica.md)
