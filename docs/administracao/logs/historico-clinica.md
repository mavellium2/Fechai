# Histórico de auditoria da clínica

Em **Configurações → Histórico**, a clínica consulta eventos da própria conta. Dono e Admin recebem `auditoria:ver` por padrão. A mesma permissão rege o menu, a página e o CSV. O início e o encerramento do acesso técnico aparecem com a identificação **Suporte Mavellium**. A abertura também exibe o chamado e o motivo na tela e no CSV. [Acesso de suporte](../contas/suporte.md)

- Filtre por pessoa, evento, unidade e período. As duas datas incluem o dia inteiro no fuso de Brasília. **Suporte Mavellium** pode ser escolhido no filtro de pessoa. A listagem usa paginação por data e identificador.
- A unidade aparece quando o evento aponta diretamente para uma unidade da conta ou quando o escritor registrou o vínculo no momento do evento. Membros com unidades atribuídas veem apenas eventos com vínculo comprovado a uma das unidades permitidas. Eventos antigos sem vínculo ficam disponíveis para quem pode consultar a conta inteira.
- A tela mostra rótulos do catálogo, nomes da equipe pela ficha atual, o IP válido de membros identificados e mudanças de campos permitidos. Os IPs e identidades individuais do suporte, as credenciais, os textos de atendimento e o conteúdo bruto dos snapshots ficam fora da resposta. A seção exige uma sessão própria da clínica em conta ativa.
- Os pedidos, decisões, consultas de conversa e aberturas de áudio aparecem com seus rótulos. A liberação de edição mostra a justificativa e o chamado. A edição do nome da clínica inclui os valores antes e depois.
- **Exportar CSV** usa os mesmos filtros e o mesmo recorte do servidor, incluindo as páginas seguintes. A data no arquivo está em UTC. O download vem sem cache e protege células que poderiam ser interpretadas como fórmulas.

O histórico da clínica é somente leitura. A reversão continua disponível no painel administrativo. [Auditoria da plataforma](./_index.md) · [Permissões e recorte de unidades](../../plataforma/configuracoes/equipe-e-unidades.md)
