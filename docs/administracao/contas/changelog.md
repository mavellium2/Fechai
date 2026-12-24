# Gestão de contas — Histórico

## 2026-12-24 — Custo de IA na ficha

**Plano e limites** mostra o **Custo de IA** do cliente em 30 dias, o mesmo número de **Modelos de IA › Uso**. [Regras](../ia/domain.md)

## 2026-12-22 — Painel do cliente com um clique

O formulário de acesso de suporte (motivo e chamado) e a área `/admin/suporte` saíram. O botão abre o painel do cliente direto, com registro na trilha e aviso ao Dono. Conversas, Contatos e CRM continuam fechados quando a clínica exige aprovação. [Regras](suporte.md)

## 2026-12-17 — Plantão do WhatsApp

Em **Clientes**, o superadmin vê as quedas de QR das contas ativas e pode assumir o atendimento. A decisão fica registrada no incidente. [Prazos e procedimento](../../CONTINGENCIA-WHATSAPP.md)

## 2026-12-05 — Ligar o CRM com funis

Em **Funis de oportunidades**, cliente migrado ganhou **Ligar CRM com funis** e **Desligar**. Ligar realinha os funis e troca o quadro que o cliente vê; enquanto ligado, simular, aplicar e desfazer ficam indisponíveis ([regras](../../../src/modules/opportunities/README.md#crm-com-funis)).

## 2026-12-05 — Migração do CRM para os funis

Em **Acessos**, a ficha do cliente ganhou **Funis de oportunidades**, com Simular, Aplicar migração e Desfazer. Aplicar não muda o CRM, as conversas nem os relatórios ([regras](../../../src/modules/opportunities/README.md#migração-do-crm-atual)). Coluna nova `Tenant.funnelsMigratedAt`: `db push` + `generate`.

## 2026-12-05 — Sem responsável por cliente

Saíram o **Responsável na Mavellium** da ficha, da lista e da conta do preenchimento: não há responsável por cliente. A coluna `TenantProfile.mavelliumOwnerId` fica sem uso. Sem mudança no banco.

## 2026-12-05 — Dar e tirar SuperAdmin

Em `/admin/usuarios`, **Tornar SuperAdmin** e **Remover SuperAdmin**, com aviso do que muda. Quem está numa conta de cliente com outras pessoas é movido para a conta de quem promove; único Dono ou pessoa com histórico no cliente não é movida. Ninguém muda o próprio acesso, as sessões caem e fica nos logs. Sem mudança no banco.

## 2026-12-05 — SuperAdmin cria usuários

**Novo usuário** em `/admin/usuarios` e na Equipe da ficha, e **Criar acesso** para a pessoa já cadastrada sem login (o cadastro é vinculado, sem duplicar). Nome, e-mail, cargo e senha temporária, com o mesmo limite do plano e e-mail único. Não cria SuperAdmin. Sem mudança no banco.

## 2026-12-05 — Por que fecharam e comparação de clientes

A ficha ganha **Por que fecharam**: motivos da compra, o que quase impediu e se queremos mais clientes assim. O menu **Comparar** (`/admin/comparar`) mostra o que os clientes têm em comum, com recorte pelo perfil desejado ou por qualquer resposta, as explicações escritas e a tabela lado a lado. Sem mudança no banco.

## 2026-12-05 — Empresas e softwares dos clientes

Em **Parceiros e momento**, marketing, tráfego pago, sistema de gestão e atendimento/CRM viram registros com período; trocar guarda o anterior e o motivo da saída, e as trocas entram no Histórico. Menu **Empresas**: cada agência ou software cadastrado uma vez, com contatos, quem usa e quem saiu. O texto livre anotado antes continua aparecendo até a empresa ser cadastrada. Tabelas `SupplierCompany` e `ClientSupplier`: `db push` + `generate`.

## 2026-12-05 — Plano e limites com valores datados

A tela mostra o plano, o valor de hoje, o próximo reajuste e o consumo. **Registrar valor** guarda quanto o cliente paga a partir de uma data; o futuro entra em vigor sozinho, e os relatórios usam o valor de cada mês. Substitui o campo "Preço cobrado" (o que já estava nele segue valendo antes do primeiro registro). É registro: não emite cobrança nem marca pagamento. Tabela `TenantPrice`: `db push` + `generate`.

## 2026-12-05 — Perfil preenchido e responsável

Menu **Preenchimento** na ficha: responsável na Mavellium e o que falta saber, por seção. A lista de clientes mostra a porcentagem e o responsável. Banco: coluna `TenantProfile.mavelliumOwnerId` (`db push` + `generate`).

## 2026-12-05 — CNAEs e negócio detalhado

A Identificação traz os CNAEs, porte, natureza jurídica, capital social e Simples pela consulta do CNPJ. O menu **Negócio** da ficha tem Estrutura, Oferta e público, Atendimento e Ponto de partida, e o preenchido aparece no Perfil. Colunas novas `TenantProfile.cnaes` e `companyData`: `db push` + `generate`.

## 2026-12-05 — Conta dentro da ficha

O botão **Gerenciar** e o painel lateral saíram da lista de clientes. O conteúdo está no grupo **Conta** da ficha: Plano e limites, Acessos e Administração. A linha inteira abre a ficha.

## 2026-12-05 — Foto das pessoas

A foto de cada pessoa se troca no perfil dela ou em Informações. Com login, é a mesma foto da conta no Fechai; sem login, fica em `ClientPerson.avatarUrl` (`db push` + `generate`). `AvatarPicker` passou para `components/ui`.

## 2026-12-05 — Histórico do cliente

Menu **Histórico** na ficha: reuniões, decisões, campanhas, problemas (com solução), contatos, entregas e anotações, com próximos passos e quem da clínica participou. Entram sozinhos quedas do WhatsApp, campanhas, disparos, relatórios e mudanças de conta. Problema em aberto aparece nos pontos de atenção; reunião ou contato atualiza o último contato da pessoa. Tabela `ClientEvent`: `db push` + `generate`.

## 2026-12-05 — Parceiros, mídias e uso no Fechai

A ficha ganha **Parceiros e momento** (marketing, tráfego pago, verba, sistema, objetivos, dificuldades, resultados), **Mídias** (logo, identidade, fotos e outros arquivos, cores e fontes; o logo vira a foto do Perfil) e **Uso e resultados** (conta, indicadores de `/relatorios`, pontos de atenção, quem usa, dias, horários e telas). O painel passa a contar telas abertas (`modules/product-usage`). Banco: `TenantProfile.context` e tabelas `ClientMedia` e `UsageHit`: `db push` + `generate`.

## 2026-12-05 — Relacionamento com a pessoa

Terceiro item no menu da pessoa: como abordar (canal, horário, perfil de conversa, relação com a Mavellium, o que valoriza, como decide, observações), rotina na clínica, treinamento e uso do Fechai, redes, interesses e nosso último contato. Aparece no perfil da pessoa e, resumido, nos contatos principais. Coluna nova `ClientPerson.relationship` (JSON): `db push` + `generate`.

## 2026-12-05 — Menu da pessoa

Abrir uma pessoa da equipe acrescenta no menu lateral um grupo com o nome dela, com Perfil e Informações (`&aba=informacoes`). Clicar na linha da Equipe leva a esse perfil; o modal ficou só para adicionar pessoa.

## 2026-12-05 — Perfil da pessoa

Cada pessoa da equipe do cliente tem um perfil de leitura (`?secao=equipe&pessoa=…`), aberto pelos cartões do Perfil ou por “Ver perfil” na Equipe: idade, próximo aniversário, papel na compra, ordem de abordagem, contato e, para quem tem login, cargo e último acesso. “Editar” abre o mesmo formulário da Equipe.

## 2026-12-05 — Contatos principais em ordem

O cliente pode ter vários contatos principais, numerados pela ordem de abordagem (1º = conquistar primeiro). `ClientPerson.contactRank` substitui `isPrimary`; a posição escolhida empurra os demais e remover alguém sobe os seguintes. Base com `isPrimary` já gravado: copiar para `contactRank` antes de remover a coluna.

## 2026-12-05 — Ficha do cliente: Perfil visual

A ficha abre no Perfil, uma tela só de leitura: tempo de empresa e de Fechai, contato principal com WhatsApp e e-mail, donos e sócios (função Dono ou Sócio), restante da equipe, dados do negócio e aniversários dos próximos 60 dias (`modules/client-profile/profile-view.ts`). Identificação passou para `?secao=identificacao`.

## 2026-12-05 — Datas e busca por CNPJ

Data de abertura na Identificação (`TenantProfile.foundedOn`) e nascimento na pessoa da equipe (`ClientPerson.birthDate`). O CNPJ consulta a BrasilAPI pelo navegador e preenche só os campos vazios; ao salvar a Identificação, sócios pessoa física que ainda não estão na equipe entram com a função Sócio (comparação por nome, sem acento e caixa).

## 2026-12-05 — Sexo e exclusão de função

A pessoa da equipe do cliente tem o campo Sexo, que escolhe entre “Dr.” e “Dra.” (`ClientPerson.sex` substitui `feminine`); sem ele, prefixo com duas formas não aparece. Função sem ninguém pode ser excluída direto na lista.

## 2026-12-05 — Funções

A pessoa da equipe de um cliente pode ter várias funções. O menu Funções (`/admin/funcoes`) cadastra as funções do sistema todo, com prefixo opcional no nome (“Dr.”/“Dra.”); o seletor da pessoa também cria função nova. Tabela nova `JobRole`; `ClientPerson` passa a guardar `jobRoleIds` e `feminine`.

## 2026-12-05 — Ficha do cliente: Equipe

Os campos de responsável saíram da Identificação. O menu Equipe lista logins e pessoas sem login (`ClientPerson`), com função, papel na compra e um contato principal, que aparece no cabeçalho. Não altera acesso. Tabela nova: `db push` + `generate`.

## 2026-12-05 — Ficha do cliente: perfil

O nome do cliente na lista abre `/admin/clientes/[tenantId]`, no mesmo desenho de Configurações (menu lateral e painel), com as seções Identificação (o CEP preenche o endereço, que continua editável) e Negócio e histórico por campo ([módulo](../../../src/modules/client-profile/README.md), [SDD](../../SDD/perfil-clientes.md)). Tabelas novas `TenantProfile` e `TenantProfileHistory`: `db push` + `generate`.

## 2026-12-05 — Menu Usuários

`/admin/usuarios` lista as pessoas de todos os clientes (nome, e-mail, cliente, cargo e acesso), com busca, “Ver como” e troca de senha. Superadmins aparecem sem ações. A lista mostra até 100.

## 2026-12-05 — Contas passa a se chamar Clientes

No painel do superadmin, o menu e os textos desta tela usam “cliente”. A rota passou de `/admin/contas` para `/admin/clientes` (o endereço antigo redireciona). Os demais nomes no código não mudaram.

## 2026-11-24 — Controle e exportação do CRM

O gerenciamento da conta passa a liberar e desativar o CRM pelo superadmin. A exportação incorpora pipeline, etapas e histórico da conta.

## 2026-11-23 — Guia por funcionalidade

Incluído o mapa de domínio, telas, consultas, ações e padrões desta área.
