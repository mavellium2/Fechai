-- Dado, não schema. Desliga a exigência de aprovação do Dono para o suporte
-- consultar conversas e áudios em TODAS as contas existentes.
--
-- Sobrescreve a escolha que cada Dono tenha feito em Configurações -> Acesso de
-- suporte. O Dono pode religar a exigência a qualquer momento por lá.
-- Rodar uma vez por ambiente, depois do `prisma db push` (que muda o padrão
-- das contas novas). Conferir antes:
--   SELECT count(*) FROM "Tenant" WHERE "supportConversationApprovalRequired";
UPDATE "Tenant" SET "supportConversationApprovalRequired" = false
WHERE "supportConversationApprovalRequired" = true;
