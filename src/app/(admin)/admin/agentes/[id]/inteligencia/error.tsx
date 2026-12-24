"use client";

import { PanelError } from "@/components/shell/PanelError";

export default function AgentIntelligenceError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <PanelError error={error} reset={reset} />;
}
