# account

Foto de perfil de quem usa o painel.

- `avatar-file.ts`: tamanho máximo e tipo do arquivo. O tipo vem dos primeiros bytes, nunca do nome ou do que o navegador informa. SVG não é aceito.
- `avatar-store.ts`: `storeAvatar` grava cada envio como arquivo novo na CDN. `discardAvatar` apaga a foto antiga e nunca lança.

Nome, e-mail, papel e permissões ficam em [`team`](../team/README.md).
