import { redirect } from "next/navigation";
import { requireSuperadmin } from "@/lib/session";
import { ADMIN_SETTINGS_GROUPS } from "./sections";

/** A área abre na primeira seção do menu. */
export default async function AdminSettingsPage() {
  await requireSuperadmin();
  redirect(ADMIN_SETTINGS_GROUPS[0].items[0].href);
}
