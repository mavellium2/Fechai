# Página Disparos

Documentação completa de acesso, arquivos de importação, templates, fila,
estados, deploy e testes em
[`src/modules/broadcasts/README.md`](../../../modules/broadcasts/README.md).

- `layout.tsx` e `page.tsx`: guarda de acesso e estado da conexão.
- `NewBroadcastWizard.tsx`: novo disparo em três etapas. As regras (o que falta em
  cada etapa, prévia, quem não tem nome) são funções puras em `broadcast-draft.ts`.
  `use-audience.ts` guarda contatos e espaços; `use-broadcast-review.ts`, o rascunho,
  o teste, as confirmações e o envio. `AudienceStep`, `ReviewStep`, `SendOptions` e
  `WizardFooter` desenham.
- `BroadcastList.tsx`, `CampaignDetail.tsx` e `RecipientList.tsx`: histórico,
  resultados e destinatários.
- `modelos/TemplateEditor.tsx`: editor de modelo. Texto e variáveis em
  `use-template-body.ts`, topo em `HeaderField`, botões em `ButtonsSection` e pendências
  em `template-editor-rules.ts`.
- `prepare-actions.ts` monta o rascunho; `detail-actions.ts` consulta e exporta.
- `actions.ts`: autorização repetida em cada chamada, importação validada no
  servidor, confirmação idempotente, consultas isoladas por tenant e modelos
  Excel/JSON para download, testes idempotentes, pausa/retomada e exportação.
