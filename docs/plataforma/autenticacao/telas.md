# Autenticação — Telas

- `LoginForm` usa credenciais e consulta o freio. O botão do Google depende de `isGoogleAuthConfigured`.
- Com verificação em duas etapas, o login por senha pede o código no formulário e o Google encaminha para `/login/segundo-fator`. Ambos aceitam um código do autenticador ou um código de recuperação.
- Em `/configuracoes/seguranca`, a pessoa ativa a verificação pelo QR local ou pela chave manual, confirma um código e recebe os códigos de recuperação uma vez. A tela mostra quantos códigos restam. Quando o Dono exige a ativação, a pessoa entra nessa tela após validar senha ou Google e faz um novo login depois de cadastrar o autenticador.
- O superadmin usa a mesma tela dentro do painel, em `/admin/configuracoes/seguranca`. Com sessão aberta, `/configuracoes/seguranca` o leva para lá.
- **Desativar verificação** abre um aviso com os riscos e pede um código do aplicativo ou de recuperação. Ao confirmar, as sessões são encerradas. Se o Dono exige a verificação, a tela explica por que não é possível desativar.
- O Dono pode aplicar a exigência a toda a clínica depois de ativar a própria verificação. Pessoas sem autenticador são encaminhadas à ativação no próximo login.
- Depois de entrar (credenciais ou Google), a pessoa volta para a página pedida em `?callbackUrl=`. Só caminho interno é aceito; sem ele, o destino é o painel do papel.
- `/esqueci-senha` retorna mensagem genérica para qualquer e-mail. `/redefinir-senha/[token]` trata token inválido, vencido e usado com a mesma mensagem.

## Painel ao lado do formulário

O [layout](../../../src/app/(auth)/layout.tsx) põe o mesmo painel escuro em todas as telas de acesso, do login ao cadastro. Ele passa sozinho por cinco cenas. Em todas, são os mesmos blocos 3D que mudam de lugar, tamanho e cor.

| Cena | O que os blocos formam | O que ela conta |
| --- | --- | --- |
| Agente | A hora do aparelho | Quem chama agora já é atendido |
| Agenda | O mês de amanhã, com o dia marcado em coral | O agente marca e lembra a pessoa |
| CRM | O quadro, com um cartão que vai de "Em conversa" a "Fechado" | A conversa e a agenda mudam a etapa, e a equipe fecha |
| Equipe | Uma pessoa de fone, que acena | O atendente assume com o resumo da conversa |
| Disparos | Uma lista de pessoas, que recebe a mensagem e responde | O envio é revisado, e a resposta volta para a conversa |

A mesma pessoa fictícia atravessa as cinco cenas, e cada volta traz outro negócio. As conversas são as [da página inicial](../../../src/app/(marketing)/_home/jornada/segmentos.ts).

### Arquivos

| Arquivo de [palco/](../../../src/app/(auth)/_components/palco) | Papel |
| --- | --- |
| `roteiro.ts` | Ordem, textos e duração das cenas. Cada cena tem atos. O `/cadastro` troca o texto da primeira |
| `cenas.ts` | O que os blocos formam e o que os balões dizem em cada ato |
| `Palco.tsx` | As frases e quando a demonstração pode andar. A primeira frase vem pronta do servidor |
| `useRoteiro.ts` e `Abas.tsx` | Passagem automática, escolha de uma cena e pausa |
| `Cenario.tsx` e `Falas.tsx` | O canvas, os balões e a medida do espaço que sobra entre eles |
| `desenhos/` | Um arquivo por desenho. `base.ts` decide para onde vai cada bloco na troca |
| `elenco.ts` e `ritmo.ts` | Queda, troca de lugar e câmera. Pulo, onda e tremor |
| `impressos.ts` | Números, nomes e o rosto escritos nos blocos |
| `useHora.ts` | Hora e dia do aparelho. Acerta na virada do minuto e na volta à aba |
| `avisos.ts` | O formulário conta em que fase está |

### Como ele reage

| Quando | O que acontece |
| --- | --- |
| Ninguém mexe | As cenas se revezam. A volta leva cerca de 37 segundos |
| A pessoa escolhe uma cena | Ela toca até o fim e fica. O botão no fim das abas volta a passar todas |
| A pessoa digita | Uma coluna pula por tecla. A cena só troca quatro segundos depois da última |
| O login ou o cadastro é enviado | Uma onda passa até a resposta chegar |
| O envio dá errado | Os blocos tremem uma vez, e a cena não troca enquanto o erro estiver na tela. Quem explica o erro é o formulário |
| O envio dá certo | Os blocos viram o check da marca, a partir de qualquer cena |

- **Digitação:** o painel só sabe que houve uma tecla. Ele não lê o valor de nenhum campo, e deve continuar assim.
- **Envio:** o login e o cadastro chamam `useAvisaPalco(fase, ...erros)`. Nos outros formulários, os blocos só reagem às teclas.
- **O painel nunca atrasa a entrada:** a troca de página segue o tempo do botão, e o check se forma enquanto a próxima tela carrega. Não espere a animação terminar.
- **Entre um ato e outro, nada é desenhado.** Cada movimento termina antes do ato seguinte. Não acrescente movimento contínuo ao lado de um campo de texto.
- **Só o que o produto faz:** no CRM, a conversa e a agenda mudam a etapa até "Compareceu", e [quem fecha é a equipe](../../painel/crm/domain.md#movimento-automático). No disparo, alguém revisa e confirma antes do envio. Não escreva o contrário.
- **Menos movimento:** cada cena aparece pronta, no último ato, e só troca pelas abas.
- **Sem WebGL2:** fica a primeira cena, com a hora em texto e sem abas. Sem JavaScript, só a primeira frase.
- **Celular e tablet em pé:** abaixo de 1024 px o painel não aparece, e nada do 3D é baixado.

O desenho, a luz e a câmera são [peças do site público](../site-publico/telas.md#peças-comuns).

### Para acrescentar ou trocar uma cena

1. Inclua a cena em `CENAS`, no `roteiro.ts`. Em 1024 px cabem cinco abas de até oito letras.
2. Crie o desenho em `desenhos/` com `monta()`, usando no máximo os 76 blocos de `PECAS`. O que for escrito neles entra na lista de `impressos.ts`.
3. Ligue o desenho e os balões em `cenas.ts`. O último ato precisa contar a cena inteira.

### O que conferir ao mudar

- `npx vitest run tests/acesso-painel.test.ts` cobre as horas do dia, quatro anos de calendário, o caminho do cartão no CRM, a troca entre todas as cenas, o check a partir de cada uma e se algum bloco passa das laterais do painel.
- `/login`, `/cadastro` e `/esqueci-senha` em 1024×768, 1280×640, 1440×900 e 1920×911, nas cinco cenas: os blocos não encostam nos balões nem na frase.
- Uma hora estreita e uma larga, como 11:11 e 20:08, e um mês de seis semanas, como janeiro de 2027.
