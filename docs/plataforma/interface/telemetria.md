# Telemetria de produto

O PostHog recebe eventos explícitos do produto com identificadores pseudônimos do operador e da sessão. A inicialização desliga a captura de página, interações automáticas, exceções e gravações de sessão e de console. O filtro de envio bloqueia eventos e identificação nas rotas com dados de pacientes. Eventos de atendimento que possam disparar após uma mudança de página também ficam fora do catálogo.

O cabeçalho `Referrer-Policy: strict-origin` limita também o referenciador HTTP à origem, inclusive em um coletor no mesmo domínio.

[`product-telemetry.ts`](../../../src/lib/product-telemetry.ts) reconstrói as propriedades de cada evento permitido. Qualquer novo evento deve ter finalidade e campos definidos no catálogo. Use enums, contagens ou booleanos. O filtro descarta nome, e-mail, telefone, identificadores de contatos, URLs e texto livre. Os eventos enviados desativam o enriquecimento por GeoIP. A configuração do cliente também mascara texto, atributos e campos e bloqueia o seletor `#conteudo` para gravações. [Controles de privacidade do PostHog](https://posthog.com/docs/session-replay/privacy)

## Logs de operações

Registre o rótulo fixo da operação e, quando disponível, o status HTTP em [`logProtectedFailure`](../../../src/lib/protected-log.ts). Use apenas códigos conhecidos e contagens para outros diagnósticos. Objetos de erro, mensagens de exceção, corpos de resposta e campos dinâmicos de fornecedores podem conter dados do paciente. A saída automática do Prisma registra somente um rótulo de falha. As guardas de escopo continuam ativas.

O ESLint executado no CI reprova argumentos de `console.*` que referenciem campos sensíveis ou erros nas áreas de atendimento e integrações e nos workers. A regra cobre referências diretas, objetos e interpolações. Preserve os diagnósticos com rótulos fixos, status HTTP validados e contagens. O BullMQ usa rótulos seguros nas falhas registradas em Redis e continua aplicando as tentativas configuradas. No ambiente local, o envio simulado de e-mail registra apenas o rótulo da operação.

## Validação

Os dois valores públicos entram na compilação. Use `TEST_NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN` e `TEST_NEXT_PUBLIC_POSTHOG_HOST` no laboratório, com um destino de teste separado. A imagem de produção recebe `NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN` e `NEXT_PUBLIC_POSTHOG_HOST` das variáveis do GitHub Actions, ou do Compose quando a imagem for compilada localmente. O SDK permanece desativado se faltar qualquer um dos dois valores. Configure o projeto de produção somente após conferir o destino e a política aplicável.

1. Em homologação, use uma clínica de teste e dados sintéticos com marcadores distintos para nome, telefone e mensagem. Processe uma conversa pelo web e pelo worker, incluindo uma falha simulada de fornecedor que devolva os marcadores no corpo da resposta. Confira que os marcadores ficam ausentes dos logs dos dois processos e do motivo da falha no BullMQ.
2. Abra Conversas, Contatos e Agenda com o coletor local ativo. Verifique que essas telas ficam sem eventos enviados. Acione, em seguida, um evento permitido fora das telas clínicas e confira que o coletor recebe somente os campos autorizados no catálogo.
3. No projeto correto do PostHog, confira as gravações, os eventos e suas propriedades na janela do ensaio. Registre o resultado, a região, a retenção e a existência de histórico de versões anteriores. Confira a opção de descarte de IP no projeto separadamente do enriquecimento por GeoIP. [Armazenamento de dados](https://posthog.com/docs/privacy/data-storage)

Compare a região atual com a opção UE usando o projeto e os termos aplicáveis. Uma migração exige validar com Operações e Privacidade o destino e o tratamento do histórico. Para a integração, `NEXT_PUBLIC_POSTHOG_HOST` e o token público precisam corresponder ao projeto escolhido. [Projetos PostHog](https://posthog.com/docs/settings/projects)
