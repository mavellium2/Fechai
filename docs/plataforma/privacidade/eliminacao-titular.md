# Solicitação de eliminação de dados do titular

A prévia do SEG-15 fica em **Contatos → ficha do contato → Privacidade**. Ela serve para a clínica estimar o trabalho de revisão antes de decidir como tratar a solicitação. A consulta usa um cadastro por vez, dentro da conta e das unidades autorizadas para a pessoa que opera a ficha, com `pacientes:lgpd`, acesso de leitura e sessão fora da personificação.

A prévia lê o banco local e exibe contagens de registros e sinais de vínculos externos. Ela preserva os dados e as filas, e a conferência no serviço externo fica com a equipe responsável. Contagens de referências de áudio podem apontar para o mesmo arquivo. Uma integração sem sinal na prévia ainda pode guardar cópias, por exemplo após a remoção de um vínculo local. Gere a prévia novamente se o pedido avançar para aprovação, pois os dados podem mudar.

## Registrar o protocolo

Na mesma aba, escolha o motivo, confirme a verificação da identidade ou da representação e registre a solicitação. A ficha passa a exibir o protocolo, a data e o motivo. A operação registra um único protocolo por ficha e o mantém se a solicitação for reenviada.

O cadastro fica disponível durante a revisão e depois de registrar a decisão. A trilha registra o protocolo e o motivo categórico no evento `privacy.contact_erasure_requested`. Use o protocolo no acompanhamento restrito da clínica, onde ficam as evidências e a decisão de tratamento.

## Registrar a decisão

1. O Dono ou o Admin gera a prévia na aba **Privacidade**, confere o escopo do pedido e verifica a decisão no registro restrito da clínica.
2. Para registrar a aprovação, informe o código da decisão, como `PRIV-123`, e confirme a revisão. Para devolver, selecione a pendência ou registre a retirada de uma aprovação já feita. Guarde os documentos e dados do titular no registro restrito.
3. Depois de resolver uma pendência, confira a prévia novamente e registre a nova decisão no mesmo protocolo. Se outra pessoa mudar a decisão enquanto a ficha estiver aberta, atualize a página antes de prosseguir.

A aprovação registra a decisão da clínica. O evento `privacy.contact_erasure_reviewed` registra as situações anterior e atual, o motivo categórico de devolução e a revisão do protocolo. A referência interna fica na ficha para Dono e Admin. A gravação da situação e a da auditoria ocorrem na mesma transação.

## Executar uma decisão aprovada

A execução começa desabilitada. Após a definição de guarda e exceções da SEG-18, Operações registra em `LGPD_ERASURE_APPROVALS` uma lista JSON com uma decisão por clínica. Um exemplo sintético é `[{"tenantId":"clinica-de-teste","decision":"POL-123"}]`. A referência aponta para a política aprovada e é independente do código da solicitação individual. Uma lista ausente, inválida ou com decisões duplicadas para a clínica bloqueia a execução. Configure também `LGPD_SUPPRESSION_KEY` e `ENCRYPTION_KEY` conforme o ambiente.

1. Em **Contatos → ficha → Privacidade**, confira a prévia, o motivo, os destinos externos e os dados de terceiros. Guarde no registro restrito as referências necessárias às solicitações manuais antes de apagar a ficha.
2. Na seção **Eliminação definitiva**, digite novamente o código da decisão do protocolo. Se o titular pediu o bloqueio do número, marque a opção. O sistema também preserva bloqueios anteriores, a recusa registrada na ficha e os pedidos de parada na conversa.
3. Confirme o escopo e selecione **Eliminar dados definitivamente**. O servidor confere a função atual, a conta, a versão da decisão, os vínculos e os envios em curso. Em caso de cadastro duplicado, paciente divergente, áudio compartilhado, atendimento futuro ativo ou mudança posterior à revisão, resolva a pendência indicada e confira o escopo novamente.
4. Em **Contatos → Eliminações**, acompanhe o resultado pelo protocolo. Repita as remoções automáticas pendentes depois de conferir a conexão original. Quando restarem apenas destinos manuais, confira cada um, registre o desfecho na clínica e selecione **Concluir conferência**.

### Efeitos e recuperação

O evento `privacy.contact_erased`, a supressão, a atualização das evidências de relatórios, a remoção local e o registro de pendências compartilham a mesma transação. A remoção abrange a ficha e sua conversa, tarefas, anotações, vínculos, pesquisas, oportunidades, compromissos identificados, filas do Bitrix24, lembretes, destinatários e recibos relacionados. Os relatórios fechados mantêm os totais e substituem os identificadores das evidências atingidas. As versões recebem o hash do conteúdo tratado. A conferência de material livre ou já entregue continua no registro restrito.

A fila `ContactErasureDelivery` guarda somente os destinos pendentes e as referências operacionais cifradas para as tentativas automáticas. A primeira tentativa ocorre depois do commit. O evento `privacy.erasure_delivery` registra o saldo ou a confirmação manual. Se o processo for interrompido, aguarde a liberação da reserva de cinco minutos antes de repetir. O reprocessamento confere a conta, o protocolo e a decisão da política usada na exclusão. Uma mudança de conexão ou da chave de cifra exige conferência de Operações.

- A Bunny recebe a remoção dos áudios exclusivos da conversa. Referências duplicadas contam como um objeto.
- Google Agenda e iCloud usam a conexão identificada durante a exclusão. No Bitrix24, a aplicação confere o portal, o identificador e a referência de origem. Contatos reaproveitados ou compartilhados ficam para conferência manual.
- Pacientes e histórico importados do Clinicorp saem com a ficha. Se houver registro com nome de outra pessoa no mesmo número, a eliminação para e pede conferência. Apague também no Clinicorp: a próxima leitura traria a pessoa de volta.
- A clínica confere cópias do WhatsApp e do Clinicorp, destinos sem vínculo inequívoco e registros históricos de auditoria quando sinalizados. A trilha preserva os registros anteriores. Confira também cópias externas sem vínculo local e restaurações conforme a matriz abaixo.

## Preparar a solicitação

1. Verifique a identidade e a representação pelo canal da clínica e registre o protocolo com acesso restrito. Identifique os cadastros, o período e os dados efetivamente abrangidos pelo pedido. [Atendimento ao titular](atendimento-titular.md)
2. Confira cadastros alternativos e contatos que compartilham telefone. O contato que conversa pelo número pode ser o responsável por outra pessoa atendida. Revise as consultas, ligações, mensagens e notas relacionadas para distinguir os dados de cada pessoa. Use a confirmação de identidade e os vínculos dos registros em conjunto. [Domínio de Contatos](../../atendimento/contatos/domain.md)
3. Use as linhas abaixo para encaminhar cada grupo ao responsável pelo sistema. Registre a decisão e as exceções antes de qualquer alteração. A prévia é a referência inicial para essa análise.

A prévia inclui atribuições, transbordos, origem de anúncio e remarcações. A contagem de agendamentos com nome ausente ou divergente ajuda a localizar casos que precisam de identificação manual. A clínica também confere os demais agendamentos pelo vínculo e pela identidade verificada.

## Matriz para decisão

Use a matriz para decidir se o protocolo comporta a eliminação definitiva. Para cada grupo, registre o que pode ser eliminado, o que deve ser anonimizado e o que requer guarda, com motivo, escopo, prazo, gatilho de revisão e responsável. [Inventário e retenção](inventario.md)

| Grupo | Ação candidata após aprovação | Decisão a registrar |
| --- | --- | --- |
| Cadastro, CRM e atendimento | Eliminar dados do titular em `Lead`, registros ligados e conteúdo da conversa, ou remover os identificadores e partes atribuíveis ao titular onde houver conteúdo compartilhado. Revisar textos, variáveis, transcrições, resumos, notas e vínculos nas duas direções. | Quais registros pertencem ao titular e quais contêm dados de terceiros ou atendimentos realizados em nome de outra pessoa. Definir como tratar oportunidades, indicadores e vínculos restantes. [Contatos](../../atendimento/contatos/_index.md) |
| Agenda, satisfação, campanhas, lembretes e filas | Resolver agendamentos e respostas por vínculo confirmado. Conferir jobs, destinatários, recibos e eventos correlatos antes de remover dados locais. Bloquear a recriação por uma tarefa antiga enquanto a decisão for aplicável. | Quais compromissos exigem guarda, como conduzir os que estão agendados e quais estados mínimos de uma automação podem ser preservados para evitar reenvio. Conferir separadamente registros de destinatários sem vínculo direto a um cadastro. [Agenda](../../operacao/agenda/_index.md) · [Disparos](../../resultados/disparos/_index.md) |
| Áudio e mídia na Bunny | Localizar e validar os objetos na origem privada e na legada. Deduplicar as referências, verificar compartilhamento, remover os objetos autorizados e invalidar o cache. Conferir origem e distribuição depois da operação. | Quais arquivos são exclusivos do caso e quais precisam de guarda ou edição devido a terceiros. Definir como tratar cópias baixadas pela clínica. [Origem privada e conteúdo legado](../../atendimento/conversas/audio-privado.md) |
| WhatsApp, calendários e Bitrix24 | Usar a conexão correta para localizar cópias e eventos, encaminhar ao responsável pelo destino e confirmar o resultado. Conferir o aparelho da clínica, jobs pendentes e eventos sem referência local. | Quais cópias estão sob controle do Fechai, da clínica ou de outro fornecedor. Definir o tratamento da agenda em uso e dos espelhos, inclusive quando a API só admite cancelamento ou quando a ação precisa ser manual. [WhatsApp](../../operacao/whatsapp/_index.md) · [Calendários](../../operacao/calendarios/_index.md) · [Bitrix24](../../operacao/bitrix24/_index.md) |
| IA, transcrição, telemetria e outros fornecedores | Levantar os serviços que receberam dados, inclusive os de contingência. Verificar a operação disponível no contrato, solicitar a atuação do responsável e acompanhar a resposta por destino. | Regiões, retenção, cópias, logs e tipo de confirmação disponível por serviço. [Integrações e atendimento ao titular](inventario.md#integrações-e-atendimento-ao-titular) |
| Relatórios e auditoria | Verificar identificadores em snapshots, evidências, PDFs já entregues e trilhas. Preservar apenas agregados cuja reidentificação foi avaliada. Auditar a execução por protocolo, datas, contagens e resultado, sem replicar o conteúdo eliminado. | Como tratar um fechamento aprovado que contenha dados pessoais, quais trilhas precisam de guarda e quem pode consultar registros retidos. Versionar a alteração conforme a regra de fechamento aprovada. [Relatório mensal](../../resultados/relatorio-mensal/_index.md) · [Auditoria](../../administracao/logs/_index.md) |
| Backups, réplicas e restauração | Mapear cópias e a expiração de cada uma. Em caso de restauração, reaplicar as decisões aprovadas e as supressões pertinentes antes de reabrir acesso, sincronização e envios. | Quais cópias permanecem até expiração, quem pode restaurar, como consultar o registro mínimo de ações autorizadas e quem valida o teste de recuperação. [Operação de backup](../../../deploy/BACKUP_SERVICE.md) |

### Preservar a preferência de contato

Verifique o opt-out da ficha e da conversa e preveja importações novas, retries, webhooks, integrações e restaurações. Se for necessário conservar uma marca de supressão depois da eliminação, aprove o conjunto mínimo, a finalidade, o prazo e os acessos. Avalie o risco de reidentificação de qualquer chave derivada e valide a regra pelo comportamento dos fluxos de envio. [Opt-out de Contatos](../../atendimento/contatos/domain.md)

### Evidência e encerramento

No registro restrito da solicitação, anote a versão da decisão, o responsável, o horário e o resultado por sistema. Guarde contagens, verificações após a execução e a referência do comprovante, sem acrescentar cópias do conteúdo tratado.

- **Aplicado:** a verificação posterior confirmou a alteração no sistema indicado.
- **Solicitado ao terceiro:** registre referência, data e pessoa responsável por cobrar a resposta.
- **Confirmado pelo terceiro:** registre a referência e os limites da confirmação.
- **Retido com justificativa:** registre os dados abrangidos, motivo, acesso e data de nova avaliação ou expiração.

Feche a solicitação após revisar todos os sistemas abrangidos e registrar o desfecho das pendências ou exceções aplicáveis. No ensaio em homologação, use dados sintéticos para conferir a preservação de terceiros, a continuidade do opt-out, a ausência de recriação por filas e o comportamento após restauração.
