# Exportação e atendimento ao titular

Em **Contatos → ficha do contato → Privacidade**, a clínica pode baixar uma cópia de revisão dos dados daquele cadastro. Confirme a identidade do titular e, quando houver representante, a identidade e os poderes de representação pelo canal definido pela clínica. O formulário registra a categoria confirmada. A clínica guarda a evidência no registro restrito da solicitação.

## Revisar e entregar

1. Abra a ficha do cadastro que a clínica identificou. Confira se o contato tem outros cadastros ou registros com provedores. A exportação considera um cadastro por vez.
2. Selecione quem foi verificado e baixe o JSON ou o PDF. No JSON, confirme a marca `"completed": true`. No PDF, confira o resumo e as pendências ao final. Em caso de falha ou leitura interrompida, gere o arquivo novamente.
3. Revise mensagens e respostas de satisfação, que podem mencionar outras pessoas. Confira consultas que exigem revisão e os registros vinculados. Avalie o que precisa ser incluído ou suprimido de acordo com o pedido. Áudios, notas internas e cópias mantidas por integrações precisam de conferência separada.
4. Entregue a versão revisada pelo canal seguro da clínica. Registre a entrega no acompanhamento da solicitação e descarte as cópias de trabalho conforme a política definida.

## Controles da exportação

A rota POST parte da origem configurada para o painel e exige uma conta ativa, as permissões `conversas:ver` e `pacientes:lgpd`, o recorte de unidade e uma sessão sem personificação. O evento `contacts.privacy_export_requested` registra o ator, a conta, o ID interno do cadastro e o tipo de confirmação. O arquivo só começa a ser enviado depois que essa gravação conclui. O evento registra uma solicitação de exportação.

O JSON v1 e o PDF incluem cadastro, dados selecionados de conversa e mensagens, agendamentos elegíveis, respostas de satisfação e oportunidades. O texto livre passa pela revisão da clínica. Áudio aparece como indicador de existência. Consultas vinculadas cujo nome da pessoa atendida está ausente ou diverge do cadastro entram na contagem para revisão. Credenciais, URLs de arquivos, vínculos com outros contatos e notas internas ficam fora da seleção. O download usa nome genérico e `Cache-Control: private, no-store`.

O PDF é gerado no Chromium do servidor, sem carregar recursos externos. O aplicativo gera o documento inteiro antes de enviá-lo. Históricos maiores que a capacidade de conversão ficam disponíveis integralmente no JSON.

Para pedidos de remoção, registre o protocolo na aba **Privacidade** e use a prévia para conferir registros e vínculos no recorte da ficha. A execução depende da aprovação da matriz de retenção, das exceções de guarda e do tratamento dos espelhos e backups. [Solicitação de eliminação e matriz de decisão](eliminacao-titular.md)
