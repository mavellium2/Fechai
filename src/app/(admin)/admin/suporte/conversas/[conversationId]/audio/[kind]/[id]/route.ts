import { getSupportConversationReader, isSupportConversationId, readSupportAudioReference } from "@/modules/admin/support-conversations";
import { acceptsAudioRange, privateAudioHeaders, servePrivateAudio } from "@/modules/voice/http";
import { authorizePlayback } from "@/modules/voice/playback";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ conversationId: string; kind: string; id: string }> }) {
  const reader = await getSupportConversationReader();
  if (!reader) return new Response(null, { status: 403, headers: privateAudioHeaders });

  const { conversationId, kind, id } = await params;
  if (!isSupportConversationId(conversationId) || !isSupportConversationId(id) || (kind !== "message" && kind !== "survey")) {
    return new Response(null, { status: 404, headers: privateAudioHeaders });
  }
  const range = request.headers.get("range");
  if (!acceptsAudioRange(range)) return new Response(null, { status: 416, headers: privateAudioHeaders });
  const grant = authorizePlayback(request, {
    tenantId: reader.access.tenantId, userId: reader.actor.id, accessId: reader.access.accessId,
  });
  if (grant) return grant;

  const reference = await readSupportAudioReference(reader, conversationId, kind, id);
  if (!reference) return new Response(null, { status: 404, headers: privateAudioHeaders });
  return servePrivateAudio({ reference, tenantId: reader.access.tenantId, conversationId, range, signal: request.signal });
}
