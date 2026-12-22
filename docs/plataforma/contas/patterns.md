# Cadastro e onboarding — Padrões

- Compartilhe as regras do cadastro pelo `br-lead.ts` e as de senha pelo `password-schema.ts`.
- Aplique `validateStep`, `resolveActionKeys` e `draftToPersona` do domínio do wizard para manter a compatibilidade de rascunhos e ações.
- [`lookupCep` e `listMunicipalities`](../../../src/lib/br-address.ts) consultam ViaCEP e IBGE direto do cliente. Em caso de falha, retornam `null` ou `[]`. O endereço segue visível e editável. A consulta nunca preenche número ou complemento. Contadores em `useRef` descartam respostas atrasadas.
- Trocar a UF limpa a cidade. `CityField` mantém a cidade desabilitada até escolher a UF e carregar a lista. Se a UF escolhida ficar sem lista de municípios, a cidade aceita texto livre. [Formulário de cadastro](../../../src/app/(auth)/(guest)/cadastro/signup-parts.tsx)
- Os campos de escolha do cadastro usam [`SelectField`](../../../src/app/(auth)/_components/fields.tsx) com `SelectMenu` fixo para escapar do recorte do wizard. O rótulo visível se liga ao botão por `labelId` e `aria-labelledby`. `about` explica por que um controle está desabilitado, com acesso por mouse, toque e teclado.
- A animação de altura do campo “Outro” usa `overflow-hidden`. Preserve o par `-mx-1 px-1` para o anel de foco horizontal e mantenha o `pb-1` embaixo. Margem vertical negativa reduz o espaçamento do passo e encosta o campo no bloco seguinte.
