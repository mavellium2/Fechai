# Gestão de contas — Telas

- A lista permite pesquisar, filtrar, abrir a ficha do cliente pelo nome ou pela linha e [abrir o painel do cliente](./suporte.md).
- Na ficha, o grupo **Conta** reúne **Plano e limites** (valor de hoje e o próximo, valores combinados com data, consumo, [custo de IA](../ia/domain.md) em 30 dias, mensagens por mês, ajuste de plano, cota, equipe, estrutura e teste, e o que já mudou), **Acessos** (CRM, WhatsApp e senha dos usuários) e **Administração** (baixar o JSON, suspender, excluir). **Acesso de suporte** e **Relatórios** ficam no topo.
- Em **Parceiros e momento**, marketing, tráfego pago, sistema de gestão e atendimento/CRM guardam a empresa atual, as anteriores e o motivo da saída. O menu **Empresas** (`/admin/empresas`) mostra cada uma com contatos e os clientes que usam ou usaram.
- **Usuários** também dá e tira o acesso de SuperAdmin (`modules/admin/superadmin.ts`).
- O SuperAdmin cria logins de cliente em **Usuários → Novo usuário**, na **Equipe** da ficha ou por **Criar acesso** na pessoa sem login.
- **Por que fecharam**, na ficha, guarda motivos, receios e se o cliente é o perfil desejado. **Comparar** (`/admin/comparar`) conta as respostas de todos os clientes (percentual sobre quem informou); a conta da Mavellium fica de fora.
- **CRM do Fechai**, em **Acessos**, controla o acesso ao funil. A tela informa o preparo na ativação e mantém o histórico ao desligar o acesso. Veja o [fluxo do CRM](../../painel/crm/telas.md).
- A exclusão aparece após suspender a conta, pede o nome digitado e volta para a lista.
