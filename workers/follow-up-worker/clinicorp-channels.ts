import { getBroadcastConnection } from "../../src/modules/broadcasts/connection";
import type { ScheduleConfig } from "../../src/modules/scheduling/config";
import { channelProvider, isReadyChannel, listWhatsappChannels, pickWhatsappChannel } from "../../src/modules/whatsapp/instances";
import { getWhatsAppProviderForInstance } from "../../src/modules/whatsapp/meta-config";

/** Por qual número a confirmação de uma consulta direta do Clinicorp pode sair. */

type MetaChannel = {
  kind: "meta";
  connection: NonNullable<Awaited<ReturnType<typeof getBroadcastConnection>>>;
  template: NonNullable<ScheduleConfig["metaReminderTemplate"]>;
  /** A linha do número (SEG-07): a conferência depois do claim olha esta. */
  instanceId?: string | null;
};
type EvolutionChannel = {
  kind: "evolution";
  externalId: string;
  provider: ReturnType<typeof getWhatsAppProviderForInstance>;
  /** A linha do número (SEG-07): a conferência depois do claim olha esta. */
  instanceId?: string | null;
};
export type Channel = MetaChannel | EvolutionChannel;
/** As conexões por onde a conta pode lembrar agora; cada uma existe só se estiver pronta. */
export type Channels = { evolution?: EvolutionChannel; meta?: MetaChannel };

/**
 * Por onde esta conta pode lembrar, ou null se não pode (desconectada, Meta sem
 * template). Com as duas conexões de pé, as duas entram e a escolha é por
 * paciente (`chooseChannel`).
 */
export async function channelsFor(tenantId: string, cfg: ScheduleConfig, preferredInstanceId?: string | null): Promise<Channels | null> {
  const instances = await listWhatsappChannels(tenantId);
  const channels: Channels = {};
  // SEG-07: com a linha da conversa, só ela vale para o provedor dela. O número
  // de outra unidade seria primeiro contato para o paciente (e, pelo QR, risco
  // de bloqueio do número da clínica): fora do ar, o provedor fica sem canal.
  const exact = preferredInstanceId ? instances.find((row) => row.id === preferredInstanceId) : undefined;
  const pick = (provider: "evolution" | "meta") => exact && channelProvider(exact) === provider
    ? isReadyChannel(exact) ? exact : null
    : pickWhatsappChannel(instances, provider);

  const evolution = pick("evolution");
  if (evolution?.externalId) {
    const provider = getWhatsAppProviderForInstance(evolution);
    if (provider.isConfigured()) {
      channels.evolution = { kind: "evolution", externalId: evolution.externalId, provider, instanceId: evolution.id };
    }
  }

  const template = cfg.metaReminderTemplate ?? (cfg.clinicorpReminderRule?.enabled ? cfg.clinicorpReminderRule.metaTemplate : undefined);
  const meta = template ? pick("meta") : null;
  if (template && meta) {
    const connection = await getBroadcastConnection(tenantId, meta.metaPhoneNumberId ?? meta.externalId);
    if (connection) channels.meta = { kind: "meta", connection, template, instanceId: connection.instanceId ?? meta.id };
  }

  return channels;
}

/**
 * Preserva o canal do contato; primeiro QR exige a opção específica da conta.
 * Conversa do QR em que o paciente nunca respondeu (só disparos ou mensagens
 * recuperadas) não firmou canal: vai pelo template da Meta, como paciente novo,
 * em vez de ficar sem confirmação. A conversa continua do QR.
 */
export function chooseClinicorpReminderChannel(
  channels: Channels,
  conversation: { lastInboundAt: Date | null; whatsappProvider: string | null } | null | undefined,
  allowQr = false,
): Channel | null {
  if (conversation?.whatsappProvider === "meta") return channels.meta ?? null;
  if (conversation?.lastInboundAt || allowQr) {
    // QR firmado (ou autorizado) fora do ar não migra para a Meta.
    if (conversation?.whatsappProvider === "evolution") return channels.evolution ?? null;
    if (channels.evolution) return channels.evolution;
  }
  return channels.meta ?? null;
}
