import type { Metadata } from "next";
import { CalendarIntegrationScreen } from "../_components/CalendarIntegrationScreen";

export const metadata: Metadata = { title: "Clinicorp · Integrações" };

export default function Page() {
  return <CalendarIntegrationScreen feature="clinicorp" />;
}
