# Telemetria de produto

O PostHog recebe eventos explícitos do produto com identificadores pseudônimos do operador e da sessão. A captura de página, URL, referrer, interações automáticas, exceções e gravações de sessão fica desligada na inicialização do cliente.

O cabeçalho `Referrer-Policy: strict-origin` limita também o referenciador HTTP à origem, inclusive em um coletor no mesmo domínio.

[`product-telemetry.ts`](../../../src/lib/product-telemetry.ts) valida o nome de cada evento e reconstrói as propriedades antes do envio, inclusive em eventos de identificação. Qualquer novo evento deve ter finalidade e campos definidos no catálogo. Use enums, contagens ou booleanos. Nome, e-mail, telefone, identificadores de contatos, URLs e texto livre ficam fora do payload.

## Logs de operações

Registre o rótulo fixo da operação e, quando disponível, o status HTTP em [`logProtectedFailure`](../../../src/lib/protected-log.ts). Use apenas códigos conhecidos e contagens para outros diagnósticos. Objetos de erro, mensagens de exceção, corpos de resposta e campos dinâmicos de fornecedores podem conter dados do paciente. A saída automática do Prisma registra somente um rótulo de falha. As guardas de escopo continuam ativas.

## Validação

Use dados fictícios e um coletor local de telemetria para conferir as requisições ao abrir Conversas, Contatos e Agenda e acionar um evento explícito. Insira um nome, telefone e textos de teste em formulário, URL e mensagem. O coletor deve receber apenas as propriedades do catálogo no evento explícito. Repita no fluxo de erro do web e com uma falha simulada no worker para conferir os logs.

O histórico anterior e a configuração da organização PostHog precisam de revisão operacional. Confirme região, retenção, exclusão de dados já coletados e ausência de outros scripts de captura no ambiente antes de concluir a validação.
