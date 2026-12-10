# Áudios privados de Conversas e CRM

`Message.audioUrl` guarda o áudio enviado ou recebido. `SatisfactionSurvey.commentAudioUrl` guarda o comentário em áudio. Os campos recebem uma referência `private:voz/<conta>/<conversa>/<arquivo>` nas gravações novas. O player recebe uma rota do Fechai que confere sessão, acesso ao produto, `conversas:ver`, conta ativa e unidade. A resposta envia os bytes com `Cache-Control: private, no-store`. Quando a origem devolve o arquivo inteiro com tamanho conhecido, a rota atende a leitura parcial recortando o stream. O JSON administrativo informa `hasAudio` nos registros de mensagens.

O áudio usado como material de campanha e a amostra enviada para clonar a voz do agente seguem seus fluxos próprios.

## Preparar e publicar

1. Crie uma **Storage Zone separada** na Bunny, sem Pull Zone ou domínio público associado. Configure `BUNNY_AUDIO_HOST`, `BUNNY_AUDIO_STORAGE_ZONE` e `BUNNY_AUDIO_ACCESS_KEY` no serviço web e em workers que executem fluxos de conversa. Use a senha da Storage Zone. Mantenha `BUNNY_HOST`, `BUNNY_STORAGE_ZONE`, `BUNNY_ACCESS_KEY` e `BUNNY_PULL_ZONE` apontando para a configuração original durante a migração. [Bunny Storage API](https://bunny.net/docs/storage/http)
2. Antes da publicação, ensaie em homologação com um arquivo de teste. Confirme que a origem privada entrega o arquivo com credencial e recusa o download sem ela. Depois, carregue a página com sessão de uma pessoa autorizada e reproduza e avance o áudio no navegador. Faça a mesma conferência para CRM e comentários de satisfação. A conta distinta, a unidade restrita e a sessão encerrada devem receber uma recusa ou tela de login, sem bytes de áudio.
3. Publique o código com as variáveis já provisionadas. Encerre instâncias da versão antiga que ainda gravam na zona pública, incluindo instâncias de reserva antes de usá-las para rollback. Sem a configuração privada, o atendimento e a transcrição continuam, mas os áudios novos ficam sem reprodução no histórico.

## Migrar o acervo público existente

O comando trabalha com uma conta por vez. Informe o ID interno da conta e use as configurações do ambiente escolhido. O inventário inicial lista apenas contagens. Ele faz leituras do banco e usa `BUNNY_PULL_ZONE` para reconhecer os caminhos legados.

```sh
npm run audio:migrar-legado -- --conta ID_DA_CONTA
npm run audio:migrar-legado -- --conta ID_DA_CONTA --verificar
npm run audio:migrar-legado -- --conta ID_DA_CONTA --copiar
```

`--verificar` lê as duas origens autenticadas e compara tamanho e SHA-256. `--copiar` grava na origem privada quando a leitura do destino retorna `404` e relê o arquivo antes de contar a cópia como concluída. Rode uma cópia por vez na conta após encerrar os gravadores antigos. A cópia aceita até 64 MiB por arquivo e preserva objetos privados divergentes para revisão. As referências no banco, o bloqueio público, o purge e a remoção da origem antiga seguem os passos abaixo.

A saída informa `references` (referências lidas), `objects` (caminhos únicos), `duplicates` e `invalid`. Os modos com acesso à Bunny informam ainda `matching`, `copyPending`, `copied`, `sourceMissing`, `conflicts` e `failures`. Qualquer pendência retorna código de saída 1. Objetos sem referência no banco exigem comparação com o inventário autenticado do storage. Guarde a evidência antes de remover a origem legada, pois a comparação depende dos dois arquivos.

1. Monte um inventário em leitura, com acesso operacional restrito. No banco, consulte `Message.audioUrl` junto de `Conversation.tenantId` e `SatisfactionSurvey.commentAudioUrl` junto da conversa e da conta. Separe URLs no domínio `BUNNY_PULL_ZONE` com caminho `voz/<conta>/<conversa>/<arquivo>`, valide os dois IDs contra o registro e deduplique por caminho. Compare com a listagem autenticada de `voz/` na zona antiga para localizar referências sem arquivo e arquivos sem referência. Não inclua URLs de registros reais em tickets ou logs. Preserve a lista apenas pelo tempo da operação.
2. Aplique uma regra de bloqueio do caminho `/voz/` na Pull Zone antiga, incluindo seus nomes de domínio alternativos. Depois de verificar a regra em uma amostra, invalide o cache desse prefixo. A rota do painel já lê o arquivo legado pela API autenticada da origem e continua funcionando mesmo com a entrega pública bloqueada.
3. Para cada objeto válido, baixe os bytes da **origem antiga** com a credencial da zona e suba na **origem privada** com o mesmo caminho, incluindo os diretórios. Em caso de reexecução, compare o SHA-256 antes de sobrescrever. Confirme existência, tamanho e SHA-256 por leitura da origem privada. Use somente área de trabalho com acesso restrito para arquivos temporários e apague as cópias temporárias ao terminar.
4. Depois de verificar a cópia, confira a reprodução pelo painel. A rota prefere a cópia privada para referências legadas, portanto trocar o valor do campo no banco é opcional. Para converter uma referência, use `private:` seguido do caminho preservado e restrinja o `UPDATE` ao ID, à conta e ao valor anterior. Trate caminhos fora do padrão e objetos órfãos com a equipe responsável antes de remover arquivos.
5. Para cada cópia confirmada, remova o arquivo da **Storage Zone antiga**. Valide que a API de origem antiga retorna `404`. Faça novo purge dos caminhos da Pull Zone, cobrindo seus domínios alternativos e variantes de cache. Aguarde conclusão e confira sem sessão, em cliente sem cache, que os links antigos retornam `403` ou `404`, sem redirecionamento para mídia. Confira a reprodução autorizada no painel depois da remoção. [Exclusão na origem](https://bunny.net/docs/api-reference/storage/manage-files/delete-file) · [Purge da Pull Zone](https://bunny.net/docs/api-reference/core/purge/purge-url)

Considere a migração completa quando o inventário registrar contagens de objetos copiados e verificados, pendências tratadas e evidência da recusa pública. Mantenha o bloqueio do prefixo para proteger contra restauração ou rollback que recrie objetos antigos. A regra e o purge impedem novas consultas públicas ao provedor. Cópias que alguém baixou antes e caches locais preexistentes estão fora desse alcance.

## Exclusão de conta

O fluxo administrativo tenta remover o diretório `voz/<conta>/` nas duas origens e invalidar o prefixo na Pull Zone legada, antes da exclusão no banco. A purga usa `BUNNY_API_KEY`. A operação segue a regra de limpeza best effort da exclusão de conta. Se uma origem ou a purga falhar, confira a exclusão nos serviços externos e conclua a limpeza seguindo o inventário da operação.
