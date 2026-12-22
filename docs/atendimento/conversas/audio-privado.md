# Áudios privados de Conversas e CRM

`Message.audioUrl` guarda a referência do áudio enviado ou recebido. `SatisfactionSurvey.commentAudioUrl` guarda a do comentário em áudio. As gravações novas usam `private:voz-v2/<hash da conta>/<hash da conversa>/<UUID>.<extensão>`. A pasta da conversa inclui o escopo da conta no cálculo do hash. O caminho antigo `private:voz/<conta>/<conversa>/<arquivo>` continua legível após conferir os dois vínculos.

O player usa uma rota do Fechai que confere sessão, acesso ao produto, `conversas:ver`, conta ativa e unidade. O primeiro pedido recebe um redirecionamento temporário no próprio painel. A assinatura vale cinco minutos para a rota, conta e usuário. O suporte também exige o mesmo acesso aprovado que originou o link. Cada leitura reconfere as permissões. O servidor usa `AUTH_SECRET` ou `NEXTAUTH_SECRET` com pelo menos 32 caracteres. A resposta envia os bytes com `Cache-Control: private, no-store`. Quando a origem devolve o arquivo inteiro com tamanho conhecido, a rota atende a leitura parcial recortando o stream. O JSON administrativo informa `hasAudio` nos registros de mensagens.

O áudio usado como material de campanha e a amostra enviada para clonar a voz do agente seguem seus fluxos próprios.

## Preparar e publicar

1. Crie uma **Storage Zone separada** na Bunny, sem Pull Zone ou domínio público associado. Configure `BUNNY_AUDIO_HOST`, `BUNNY_AUDIO_STORAGE_ZONE` e `BUNNY_AUDIO_ACCESS_KEY` no serviço web e em workers que executem fluxos de conversa. Use a senha da Storage Zone. Mantenha `BUNNY_HOST`, `BUNNY_STORAGE_ZONE`, `BUNNY_ACCESS_KEY` e `BUNNY_PULL_ZONE` apontando para a configuração original durante a migração. [Bunny Storage API](https://bunny.net/docs/storage/http)
2. Antes da publicação, ensaie em homologação com um arquivo de teste. Confirme que a origem privada entrega o arquivo com credencial e recusa o download sem ela. Depois, carregue a página com sessão de uma pessoa autorizada e reproduza e avance o áudio no navegador. Faça a mesma conferência para CRM e comentários de satisfação. Confirme a recusa em uma conta distinta, com unidade restrita e com a sessão encerrada. O endereço com a assinatura deve retornar `404` após cinco minutos.
3. Publique o código com as variáveis já provisionadas. Encerre instâncias da versão antiga que ainda gravam na zona pública, incluindo instâncias de reserva antes de usá-las para rollback. Sem a configuração privada, o atendimento e a transcrição continuam, mas os áudios novos ficam sem reprodução no histórico.

## Migrar o acervo público existente

O comando trabalha com uma conta por vez. Informe o ID interno da conta e use as configurações do ambiente escolhido. O inventário inicial lista apenas contagens. Ele faz leituras do banco e usa `BUNNY_PULL_ZONE` para reconhecer os caminhos legados.

```sh
npm run audio:migrar-legado -- --conta ID_DA_CONTA
npm run audio:migrar-legado -- --conta ID_DA_CONTA --verificar-bloqueio
npm run audio:migrar-legado -- --conta ID_DA_CONTA --copiar
npm run audio:migrar-legado -- --conta ID_DA_CONTA --verificar
```

`--verificar-bloqueio` faz requisições anônimas a `BUNNY_PULL_ZONE` e aos domínios alternativos informados em `BUNNY_AUDIO_LEGACY_DOMAINS` (nomes de host separados por vírgulas). Somente `403` e `404` confirmam o bloqueio. Redirecionamentos e falhas de conexão exigem revisão. A saída registra as contagens em `publicBlocked`, `publicUnconfirmed` e `failures`.

`--verificar` lê as duas origens autenticadas e compara tamanho e SHA-256. `--copiar` grava na origem privada quando a leitura do destino retorna `404` e relê o arquivo antes de contar a cópia como concluída. O destino em `voz-v2/` é derivado do caminho antigo, o que permite retomar a cópia. Rode uma cópia por vez na conta após encerrar os gravadores antigos. A cópia aceita até 64 MiB por arquivo e preserva objetos privados divergentes para revisão.

A saída informa `references` (referências lidas), `objects` (caminhos únicos), `duplicates` e `invalid`. Os modos com acesso à Bunny informam ainda `matching`, `copyPending`, `copied`, `sourceMissing`, `conflicts` e `failures`. Qualquer pendência retorna código de saída 1. Objetos sem referência no banco exigem comparação com o inventário autenticado do storage. Guarde a evidência antes de remover a origem legada, pois a comparação depende dos dois arquivos.

1. Monte um inventário em leitura, com acesso operacional restrito. No banco, consulte `Message.audioUrl` junto de `Conversation.tenantId` e `SatisfactionSurvey.commentAudioUrl` junto da conversa e da conta. Separe URLs no domínio `BUNNY_PULL_ZONE` com caminho `voz/<conta>/<conversa>/<arquivo>`, valide os dois IDs contra o registro e deduplique por caminho. Compare com a listagem autenticada de `voz/` na zona antiga para localizar referências sem arquivo e arquivos sem referência. Não inclua URLs de registros reais em tickets ou logs. Preserve a lista apenas pelo tempo da operação.
2. Aplique uma regra de bloqueio do caminho `/voz/` na Pull Zone antiga, incluindo seus nomes de domínio alternativos. Depois de verificar a regra em uma amostra, invalide o cache desse prefixo. A rota do painel já lê o arquivo legado pela API autenticada da origem e continua funcionando mesmo com a entrega pública bloqueada.
3. Execute a verificação de bloqueio, a cópia e a verificação de integridade. Confira a reprodução pelo painel. A rota prioriza a cópia em `voz-v2/`, admite a cópia privada no caminho antigo e consulta a origem legada com credencial durante a transição. Se já houve cópia em `voz/` na zona privada, inclua esses objetos no levantamento de eventuais duplicatas.
4. Trate caminhos fora do padrão, objetos órfãos e divergências. Para retirar os originais legados após a confirmação operacional, configure `BUNNY_API_KEY` com permissão de purge e repita o ID da conta no comando abaixo.

```sh
npm run audio:migrar-legado -- --conta ID_DA_CONTA --finalizar --confirmar-conta ID_DA_CONTA
```

Para cada objeto, a finalização confere novamente a integridade e o bloqueio público. Uma transação compara a conta, a conversa, a referência anterior e a quantidade de registros em mensagens e pesquisas. O banco recebe uma referência provisória `migrating:` com o SHA-256 da cópia. O player já usa exclusivamente a cópia privada nessa etapa. O comando remove o original legado, confirma `404` na origem, solicita o purge por domínio e reconfere o bloqueio anônimo antes de gravar `private:voz-v2/…`. A saída conta objetos concluídos em `finalized`. [Exclusão na origem](https://bunny.net/docs/api-reference/storage/manage-files/delete-file) · [Purge da Pull Zone](https://bunny.net/docs/api-reference/core/purge/purge-url)

Se houver interrupção, rode o inventário e confira `pendingFinalization`. Repita a finalização para as referências provisórias depois de corrigir a falha. O comando aceita que o original já tenha sido retirado quando a cópia corresponde ao SHA-256 registrado. Confira a reprodução autorizada no painel e a recusa pública nos domínios e variantes de cache usados pela clínica.

Considere a migração completa quando o inventário registrar contagens de objetos copiados e verificados, pendências tratadas e evidência da recusa pública. Mantenha o bloqueio do prefixo para proteger contra restauração ou rollback que recrie objetos antigos. A regra e o purge impedem novas consultas públicas ao provedor. Cópias que alguém baixou antes e caches locais preexistentes estão fora desse alcance.

## Exclusão de conta

O fluxo administrativo tenta remover o diretório `voz-v2/<hash da conta>/` na origem privada e `voz/<conta>/` nas duas origens. Também tenta invalidar o prefixo na Pull Zone legada antes da exclusão no banco. A purga usa `BUNNY_API_KEY`. A operação segue a regra de limpeza best effort da exclusão de conta. Se uma origem ou a purga falhar, confira a exclusão nos serviços externos e conclua a limpeza seguindo o inventário da operação.
