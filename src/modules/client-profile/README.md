# client-profile

Quem é o cliente da Mavellium. Especificação: [SDD do perfil](../../../docs/SDD/perfil-clientes.md).

- `niches.ts`: opções por nicho. Nicho novo é uma entrada aqui.
- `insights.ts`: oferta e público, atendimento e ponto de partida, numa lista que gera tela, validação, histórico e Perfil.
- `completeness.ts` e `summary-service.ts`: quanto do perfil está preenchido, na ficha e na lista. Não há responsável por cliente.
- A ficha responde **quem é o cliente** e vai alimentar o ICP. Tarefas, prazos e funil são do CRM, fora daqui.
- `fields.ts`: seções, validação, diferença entre versões e texto do histórico (sem Prisma).
- `relationship.ts`: o que a Mavellium registra sobre cada pessoa (como abordar, rotina, redes, último contato). Interno: nunca vai para tela ou API do cliente.
- `timeline.ts` e `timeline-service.ts`: histórico do cliente. Junta os registros da Mavellium (`ClientEvent`) com quedas do WhatsApp, campanhas, disparos e marcos da conta que o sistema já grava.
- `people.ts` e `people-service.ts`: equipe do cliente, com e sem login. Contatos principais podem ser vários, em ordem de abordagem (`contactRank`, sem buraco).
- `roles.ts` e `roles-service.ts`: funções do sistema todo (várias por pessoa). A primeira com prefixo aparece antes do nome; o nome gravado não muda. Função em uso não é excluída.
- O CNPJ preenche campos vazios pela BrasilAPI (`lib/br-company.ts`); datas são texto "AAAA-MM-DD" (`lib/calendar-date.ts`).
- `service.ts`: leitura e gravação por seção. Perfil e histórico vão na mesma transação.

Só o superadmin lê e edita. O endereço (CEP a UF) fica no `Tenant`; o CEP preenche os campos pelo ViaCEP (`lib/br-address.ts`). CNAEs e dados da Receita vêm da consulta do CNPJ e ficam em `TenantProfile.cnaes` e `companyData`.

## O que vem do cadastro

O `/cadastro` cria o perfil já preenchido (`modules/signup/profile.ts`), o fornecedor de sistema ou atendimento e a pessoa que criou a conta. O nome de software digitado em “Outro” entra no catálogo de empresas.

## Empresas e softwares

`suppliers.ts` e `suppliers-service.ts`. `SupplierCompany` vale para o sistema todo (nome único por `supplierKey`); `ClientSupplier` liga o cliente a ela em um serviço, com período e motivo da saída. Um atual por serviço: registrar outro encerra o anterior. `companyId` nulo é "não tem". Os textos livres antigos (`marketingCompany`, `trafficCompany`, `managementSystem`) continuam lidos até haver registro.

## Comparar clientes

`compare.ts` (puro) transforma cada perfil em respostas comparáveis, com faixas para números; `compare-service.ts` lê todos os clientes. Atributo novo é uma entrada em `ATTRIBUTES`. "Perfil que queremos" é `idealFit = "sim"`.
