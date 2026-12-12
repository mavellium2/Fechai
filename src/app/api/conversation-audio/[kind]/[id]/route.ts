import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { requireProductAccess } from "@/lib/require-product";
import { PermissionDeniedError, requirePermission } from "@/lib/session";
import { conversationUnitWhere } from "@/modules/units/units";
import { acceptsAudioRange, privateAudioHeaders, servePrivateAudio } from "@/modules/voice/http";
import { authorizePlayback } from "@/modules/voice/playback";

export async function GET(request: Request, { params }: { params: Promise<{ kind: string; id: string }> }) {
  if (!(await auth())?.user) return new Response(null, { status: 401, headers: privateAudioHeaders });
  await requireProductAccess();
  const access = await requirePermission("conversas:ver").catch((error: unknown) => {
    if (error instanceof PermissionDeniedError) return null;
    throw error;
  });
  if (!access) return new Response(null, { status: 403, headers: privateAudioHeaders });

  const { kind, id } = await params;
  const notFound = () => new Response(null, { status: 404, headers: privateAudioHeaders });
  if ((kind !== "message" && kind !== "survey") || !/^[\w-]{1,100}$/.test(id)) return notFound();

  const { tenantId, member } = access;
  const conversation = { tenantId, tenant: { status: "active" }, lead: { tenantId }, ...await conversationUnitWhere(tenantId, member) };
  const record = kind === "message"
    ? await prisma.message.findFirst({ where: { id, conversation }, select: { conversationId: true, audioUrl: true } })
    : await prisma.satisfactionSurvey.findFirst({
        where: { id, tenantId, conversation }, select: { conversationId: true, commentAudioUrl: true },
      });
  const reference = record && ("audioUrl" in record ? record.audioUrl : record.commentAudioUrl);
  if (!record || !reference) return notFound();

  const range = request.headers.get("range");
  if (!acceptsAudioRange(range)) return new Response(null, { status: 416, headers: privateAudioHeaders });
  const grant = authorizePlayback(request, { tenantId, userId: member.userId });
  if (grant) return grant;
  return servePrivateAudio({ reference, tenantId, conversationId: record.conversationId, range, signal: request.signal });
}
