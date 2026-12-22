"use client";

import { Button } from "@/components/ui/button";
import { useSaveFeedback } from "@/components/ui/toast";
import { assumeQrIncident } from "../../tenant-access-actions";

export function AssumeQrIncident({ tenantId, id }: { tenantId: string; id: string }) {
  const save = useSaveFeedback({ entity: "incidente" });
  return <Button variant="action" size="sm" loading={save.saving}
    onClick={() => void save.run(() => assumeQrIncident(tenantId, id))}>
    Assumir incidente
  </Button>;
}
