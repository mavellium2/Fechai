# Agentes no admin e MCP — Telas

- `/admin/agentes` tem três abas, e a aba aberta fica na URL (`?aba=`):
  - **Agentes**: resumo, busca, filtros e lista por empresa. A linha abre o agente e o botão **Copiar** leva à cópia.
  - **Copiar agente** (`?aba=copiar&clone=<agentId>`): três passos, com origem e destino, o que copiar e revisão. Empresa sem vaga aparece desabilitada. O botão desligado sempre diz o que falta. A cópia nasce desligada.
  - **Cópias feitas**: histórico de `AgentCloneRecord`.
- `/admin/agentes/[id]/inteligencia` tem quatro abas (`?aba=resumo|aprendizado|evolucao`; sem parâmetro abre o mapa):
  - **Mapa**: palco escuro nos dois temas, com três visões. **Rede** agrupa os itens em volta do agente, **Arquitetura** mostra o caminho entrada, contexto, modelo, ação e registro, e **Tempo** põe cada item na data em que entrou. A cor é o papel da parte e o tamanho é o uso. Ponto cheio pode ir em cópias, vazado fica na empresa e anel laranja pede atenção (dúvida sem resposta, documento com falha ou conexão caída). Linha tracejada é relação real entre itens.
  - Os sinais que correm pelos fios são mais frequentes nas partes mais usadas. Param com o agente desligado, com movimento reduzido no sistema, fora da tela ou no botão de pausa.
  - Controles: arrastar, pinça, Ctrl e rolagem (em tela cheia, só rolagem), setas, `+`, `−` e `0`, duplo clique em uma parte, minimapa ao aproximar e tela cheia com a lista opcional. A **Ficha técnica** traz modelo de IA, modelo de busca, trechos indexados, consultas à base, ações executadas, conexões e versões das instruções.
  - Ao lado do mapa (embaixo, no celular) fica a lista com os mesmos itens, que é o caminho para teclado e leitor de tela. A rede mostra até 60 itens por parte; a lista mostra todos. A busca procura no banco, e não só no que já foi carregado. **Ver crescer** e a linha do tempo mostram o agente como era em cada data.
  - **Visão geral**: a situação do agente em frases, documentos mais usados e novidades, com atalho para o mapa.
  - **O que aprendeu**: tudo o que veio do uso, desde o começo, por empresa ligada ao agente. Filtra por tipo, mostra 20 por vez e esconde nomes e telefones.
  - **Evolução**: atividade até o mês atual, **por mês** ou **acumulada**, em colunas com o total em cima. O resumo ao lado mostra o período ou o mês sob o mouse, compara com o mês anterior e liga ou desliga cada tipo. Clicar em um mês filtra os acontecimentos abaixo. A contagem é completa; a lista traz só parte dos registros e avisa quando faltam itens. A tabela segue a visão escolhida.
- `/admin/agentes/mcp` tem três abas (`?aba=novo|propostas`; sem parâmetro abre os tokens):
  - **Tokens**: por empresa, com permissões, último uso, vencimento e **Revogar**. Token que vence em até 7 dias fica em destaque.
  - **Novo token**: empresa, permissões explicadas, validade e nome. Só lista empresas ativas, porque conta suspensa é recusada na autenticação. O token aparece uma única vez, e trocar de aba não o perde. O guia de conexão traz o `.mcp.json` com o endereço do ambiente e a variável `FECHAI_MCP_TOKEN`, nunca o token.
  - **Propostas**: mudanças sugeridas por ferramentas, com as que esperam decisão primeiro. Abre a página da proposta.
- A página de proposta exibe o diff dos campos e do prompt, com ações de decisão.
