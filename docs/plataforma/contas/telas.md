# Cadastro e onboarding — Telas

- O cadastro começa pelo **tipo de negócio** e por **quem é a pessoa** (nome, e-mail, senha, telefone e função; fora de clínica, “Dono(a) / Dentista” aparece como “Dono(a)”).
- **Clínica** e **Imobiliária** têm mais duas telas: o negócio (nome, UF/cidade e tamanho) e “Como vocês trabalham”. **Outro** termina na tela do negócio (nome, cidade, qual é o negócio, tamanho e maior dor). “Como conheceu o fechai” fica sempre na última.
- As perguntas moram em `src/modules/signup/questions.ts`. CNPJ e endereço completo não são pedidos. Afiliado entra só por `/cadastro?tipo=afiliado`.
- O wizard tem quatro passos. O objetivo orienta a conversa e os processos selecionados viram ações, respeitando os limites do plano.
- Depois do wizard, o painel inicial exibe o checklist calculado a partir da configuração da conta.
