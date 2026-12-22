import type { Metadata } from "next";
import { CalendarIntegrationScreen } from "../_components/CalendarIntegrationScreen";

export const metadata: Metadata = { title: "Calendário\ da\ Apple · Integrações" };

export default function Page() {
  return <CalendarIntegrationScreen feature="icloud" />;
}
