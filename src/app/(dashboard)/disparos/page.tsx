import type { Metadata } from "next";
import { requireBroadcastAccess } from "@/modules/broadcasts/access";
import { getBroadcastConnection } from "@/modules/broadcasts/connection";
import { listBroadcastPage } from "@/modules/broadcasts/queries";
import { ConnectMetaCard } from "./ConnectMetaCard";
import { BroadcastList } from "./BroadcastList";
import { DisparosNav } from "./DisparosNav";

export const metadata: Metadata = { title: "Disparos" };

type Params = { periodo?: string | string[]; de?: string | string[]; ate?: string | string[] };
const first = (value?: string | string[]) => (Array.isArray(value) ? value[0] : value);

export default async function DisparosPage({ searchParams }: { searchParams: Promise<Params> }) {
  const raw = await searchParams;
  const period = { periodo: first(raw.periodo), de: first(raw.de), ate: first(raw.ate) };
  const tenantId = await requireBroadcastAccess();
  const [connection, campaigns] = await Promise.all([
    getBroadcastConnection(tenantId),
    listBroadcastPage(tenantId, { period }),
  ]);
  return (
    <>
      {connection || campaigns.total > 0 ? (
        <BroadcastList
          key={`${campaigns.period.key}:${period.de ?? ""}:${period.ate ?? ""}`}
          period={period}
          initial={campaigns}
          connected={Boolean(connection)}
          banner={connection ? null : <ConnectMetaCard />}
        />
      ) : (
        <>
          <DisparosNav />
          <ConnectMetaCard />
        </>
      )}
    </>
  );
}
