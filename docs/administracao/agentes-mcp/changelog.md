# Agentes no admin e MCP — Histórico

## 2026-12-24 — Acesso MCP em três abas

- Tokens, criação e propostas no mesmo padrão das telas de agentes e perguntas.
- As propostas ganharam uma lista. Antes, só dava para abri-las pelo endereço devolvido à ferramenta.
- A empresa do token precisa ser escolhida. Antes, a primeira da lista vinha marcada.

## 2026-12-24 — Mapa em rede e totais completos

- Mapa refeito como rede, com as visões Rede, Arquitetura e Tempo, tela cheia, zoom, minimapa, sinais, relações entre itens e ficha técnica do agente.
- Totais, aprendizados e atividade contam todo o período do agente, e as listas vão até o último item.
- A busca do mapa procura no banco inteiro do agente.
- Gráfico de evolução refeito: resumo fixo no lugar do balão, visão acumulada, tipos que ligam e desligam e mês que filtra os acontecimentos. A série vai até o mês atual.
- Corrigidos: itens pulados ao carregar mais e texto do rodapé por cima do botão **Criar cópia** no celular.

## 2026-12-24 — Telas de agentes mais simples

- A cópia virou um fluxo de três passos, com conjuntos prontos, avisos com correção e tela de conclusão.
- A página de inteligência passou a ter quatro abas, com lista pesquisável ao lado do mapa, enquadramento automático e controle de tempo junto dele.
- Falha de rede em detalhes, aprendizado ou leitura da origem mostra o erro e **Tentar de novo**.
- Textos em português simples no lugar de termos técnicos.
- Corrigidos: dados a coletar copiados sem terem sido marcados, nome da empresa no texto dos documentos, aviso de documento sem busca, perguntas sem máscara e contagem mensal limitada aos itens do mapa.

## 2026-12-22 — Clonagem inteligente granular e Mapa neural do agente

- Reformulada `/admin/agentes` como central da frota com estúdio de clonagem personalizável por categorias, prévia de conteúdo, análise de dependências, sanitização obrigatória no backend e histórico auditado (`AgentCloneRecord`).
- Criada `/admin/agentes/[id]/inteligencia` com grafo neural interativo em Canvas High-DPI (14 categorias cognitivas, 4 layouts, painel contextual, carregamento progressivo), dashboard interativo de métricas reais (`retrievalCount`, `usageCount`), explorador de aprendizado por empresa com mascaramento LGPD e linha do tempo interativa de evolução.

## 2026-12-22 — Cópia de agente entre empresas

A tela **Replicar agentes** virou **Copiar agente entre empresas**, com origem e destino lado a lado, vagas do plano e a lista do que vai na cópia.

## 2026-11-23 — Guia por funcionalidade

Incluído o mapa de domínio, telas, consultas, ações e padrões desta área.
