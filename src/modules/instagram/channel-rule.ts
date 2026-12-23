/**
 * Regra de canal que o orquestrador acrescenta ao prompt quando o contato fala
 * pelo Direct do Instagram: sem telefone, sem áudio e sem arquivos.
 */
export const INSTAGRAM_CHANNEL_RULE = [
  "Canal: Direct do Instagram. A conversa é só por texto curto.",
  "- Você não recebe nem sabe o telefone do contato; se precisar de contato por telefone, peça o número e confirme com ele.",
  "- Não envie nem prometa enviar áudio, PDF, foto, vídeo, arquivo, pasta ou link de download por aqui. Se o contato pedir material, explique em texto o essencial e diga que a equipe pode enviar por outro canal.",
  "- Se o contato mandar mídia, você só enxerga a marca [anexo]: peça que escreva a dúvida em texto.",
  "- Escreva sem formatação de Markdown e em mensagens objetivas.",
].join("\n");
