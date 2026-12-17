# Contingência do WhatsApp por QR

O plantonista da Mavellium assume a queda em **Admin → Clientes**, confirma o estado do aparelho com a clínica e mantém pelo menos um canal de atendimento divulgado. Use o número e a conta do alerta. Se faltar o número, confirme a unidade e a linha com a clínica antes de agir.

## Preparação por clínica

A pessoa responsável pela implantação registra os itens abaixo na ficha operacional privada da clínica. Valide com a recepção na implantação, a cada troca de aparelho e mensalmente.

| Campo | O que conferir |
| --- | --- |
| Clínica e unidade | Conta, linha principal, responsável local e telefone de voz ou e-mail alternativo |
| Reserva | Número de propriedade da clínica, aparelho carregado, acesso ao chip, pessoa autorizada e data do último teste de entrada e resposta |
| Meta | Número elegível, responsável pelos ativos da empresa, situação do cadastro e se a conexão está só para Disparos |
| Divulgação | Quem pode alterar o site, os links dos anúncios, os canais sociais e o recado da recepção |
| Plantão | Titular e substituto da Mavellium, acesso de superadmin com TOTP e destinos testados |

Se faltar reserva, combine telefone de voz e formulário ou e-mail. Registre a pendência e o responsável. Nunca guarde senhas, QR, tokens ou dados de pacientes nesta ficha.

## Primeiros 60 minutos

Conte a partir de `WhatsappIncident.startedAt`. São metas de resposta da equipe. O prazo de revisão do número depende do provedor.

| Quando | Responsável | Ação e evidência |
| --- | --- | --- |
| Até 5 min | Monitor e plantão | Conferir o canal privado e o e-mail. Abrir o link em `/admin/clientes`, localizar a linha e clicar em **Assumir incidente**. Registrar quem assumiu, horário e causa provável no atendimento interno. |
| Até 10 min | Plantonista | Ligar para a clínica por canal independente. Confirmar o aviso no celular, a unidade e se há mais linhas afetadas. Pedir à recepção que suspenda iniciativas pelo QR afetado. |
| Até 15 min | Recepção | Testar o canal alternativo com um telefone controlado. Publicar o aviso aprovado abaixo. Priorizar por telefone quem tem consulta próxima. |
| Aos 30 min | Monitor e coordenação | Se o incidente continua aberto sem responsável, o monitor aciona a coordenação no próximo ciclo. A coordenação liga para o substituto e verifica quem assumiu. |
| Até 60 min e a cada 30 min depois | Plantonista | Informar à clínica o que funciona, o próximo passo e a hora da próxima atualização. Registrar tentativas e resultado até a normalização. |

**Assumir** interrompe a cobrança de reconhecimento. A queda continua aberta até a volta da linha ou uma desconexão deliberada. Se ninguém recebeu o aviso mas há queda no painel, verifique o worker, a fila `whatsapp-health`, os destinos e as credenciais de e-mail. Acione o plantão por telefone.

## Escolha da ação

| Sinal | Conduta |
| --- | --- |
| `banido` | Tratar como restrição provável. Conferir a tela do celular com a clínica. Se houver restrição, usar a revisão oferecida no aplicativo, aguardar a decisão e manter a reserva. Evitar tentativas repetidas de pareamento e reenvios. |
| `logout` | Conferir **Aparelhos conectados** e possíveis avisos de restrição. Se o aparelho está autorizado e operacional, reconectar o mesmo número em **Integrações → Canais** na unidade correta. |
| `sumiu` | A instância está ausente. Confirmar a saúde da Evolution e o nome da instância. Usar **Conectar** para recriá-la com a clínica presente. Conferir webhook e entrada. |
| `desconectado` | Conferir internet, sessão e estado do aparelho. Verificar se houve retorno espontâneo antes de solicitar novo QR. |
| Evolution inacessível ou muitas clínicas sem entrada | Acionar infraestrutura. Conferir saúde do serviço, banco, fila e entrega do webhook. Evitar recriar instâncias em lote. Consultar o [incidente de setembro](incidentes/2026-09-21-indisponibilidade-whatsapp-evolution.md). |

A indisponibilidade do provedor e o silêncio isolado não comprovam banimento. O [código da Evolution](https://github.com/evolution-foundation/evolution-api/blob/main/src/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts) separa o motivo da sessão do status HTTP. Um logout também pode acompanhar uma [restrição exibida apenas no aparelho](https://github.com/evolution-foundation/evolution-api/issues/2693).

## Reserva e migração assistida para a Meta

1. A recepção atende a reserva pelo aparelho ou pelo canal oficial já validado. Mantenha a linha original identificada. Não substitua o aparelho na instância das conversas antigas. Não transfira a fila para outro número. Aguarde o paciente iniciar a conversa pelo canal divulgado.
2. Com a clínica, escolha um número autorizado e elegível. Uma restrição no principal pode impedir seu cadastro. Nesse caso, mantenha o atendimento alternativo e solicite revisão. O suporte confere a liberação da Meta em **Admin → Clientes**.
3. Na unidade correta, a clínica abre **Integrações → Canais → API oficial da Meta → Conectar com a Meta** e autoriza os ativos na janela oficial. Siga o [guia de cadastro](operacao/whatsapp/META_COEXISTENCIA.md). O titular realiza as verificações no aparelho.
4. Confirme se a Meta recebe atendimento. Se estiver só para Disparos, a entrada de conversas está desativada. Antes de mudar esse modo no mesmo número, retire o QR desse atendimento com a clínica. O bloqueio administrativo do QR afeta **todas as unidades**.
5. Envie uma mensagem de um telefone controlado para o número escolhido, confira **Conversas**, responda e confira o recebimento no mesmo telefone. Registre os horários. Valide separadamente a linha principal antes de reverter a divulgação.

### Mensagem para a clínica publicar

> Olá! O WhatsApp habitual da [clínica] está temporariamente indisponível. Para falar com nossa equipe, use [número ou link verificado] ou ligue para [telefone]. Se você escreveu desde [data e hora] e ainda aguarda resposta, entre em contato novamente. Por segurança, evite enviar documentos ou informações de saúde nessa primeira mensagem. Atualizaremos este aviso até [hora].

## Encerramento

- Confira entrada e resposta no número correto, painel atualizado e ausência de duplicações. Valide a volta no monitor e confirme com a recepção.
- Compare os horários da queda com as consultas e pendências da recepção. Mensagens que a Evolution não recebeu podem faltar. Verifique envios sem confirmação individualmente antes de qualquer nova tentativa.
- Atualize os canais públicos, retire o aviso temporário com autorização da clínica e registre início, reconhecimento, causa confirmada, mitigação, volta, impacto e ações pendentes. Se a clínica optou por migrar, acompanhe até o teste final mesmo que a desconexão administrativa já tenha fechado o incidente.

## Configuração do plantão

- Aplique o schema e gere o Prisma Client compartilhado pela web e pelo worker conforme o [guia de ambientes](plataforma/ambientes/_index.md). Configure Redis e mantenha o worker ativo com `WHATSAPP_HEALTH_SCAN_EVERY_MINUTES=1`. Monitore atrasos da fila.
- Configure `EVOLUTION_API_URL`, `EVOLUTION_API_KEY`, `EVOLUTION_WEBHOOK_URL` e `WHATSAPP_WEBHOOK_SECRET`. O evento autenticado complementa a consulta ao provedor. Use `NEXTAUTH_URL` para o link do painel.
- No worker, configure `WHATSAPP_OPS_WEBHOOK` com um webhook HTTPS privado que aceite JSON `{"text":"..."}`, `WHATSAPP_OPS_EMAIL` para o plantão e `WHATSAPP_OPS_ESCALATION_EMAIL` para a coordenação. Configure `RESEND_API_KEY` e `MAIL_FROM`. Para outro canal no escalonamento, use `WHATSAPP_OPS_ESCALATION_WEBHOOK`. Na ausência de destino específico, o escalonamento repete o destino inicial. Restrinja o acesso à equipe responsável. O aviso contém o número da clínica.
- Confira o recebimento em destinos controlados antes de ativar. Sem configuração, o painel continua disponível e o worker registra falha e tenta novamente. A confirmação de entrega técnica corresponde ao aceite HTTP.
- Web e worker devem compartilhar o Redis e os valores de `WHATSAPP_QR_PER_MINUTE` e `WHATSAPP_QR_PER_DAY`. Os padrões de 10 tentativas em 60 segundos e 200 em 24 horas são parâmetros internos ajustáveis. Não garantem proteção contra bloqueio. Veja as [regras de envio](../src/modules/whatsapp/README.md#contingência-do-qr).

## Ensaio de 17/12/2026

Roteiro revisado e executado em uma conta temporária no PostgreSQL local com Redis local. A primeira leitura identificou o número. O webhook simulou 403 da sessão e a consulta confirmou a queda. Duas varreduras concorrentes abriram um incidente. O canal recebeu o alerta no primeiro minuto simulado. O e-mail falhou com 503 e foi aceito na segunda tentativa. A equipe de escalonamento recebeu um aviso após 30 minutos sem reconhecimento. Numa segunda queda, o reconhecimento evitou o escalonamento.

O teste conferiu a seleção da reserva e da Meta sem desviar a conversa original, a recuperação da linha e a cota sob concorrência. Evolution, canal e e-mail foram simulados. A Meta foi representada por uma conexão de teste. O ensaio não incluiu cadastro externo, publicação do aviso ou entrega a telefones reais.

Para repetir, prepare o banco com `npm run test:db:push`. Defina `TEST_DATABASE_URL` para o PostgreSQL local de teste e `QR_TEST_REDIS_URL` para o Redis local no banco 15. Execute `npm test -- tests/whatsapp-contingencia.integration.test.ts` e confira que os dois testes rodaram. Sem as respectivas variáveis, o Vitest os pula.
