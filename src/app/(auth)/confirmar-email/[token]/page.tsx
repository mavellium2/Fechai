import type { Metadata } from "next";
import { ConfirmEmailForm } from "../ConfirmEmailForm";

export const metadata: Metadata = { title: "Confirmar e-mail", robots: { index: false, follow: false } };

/** Fora de `(guest)`: quem clica no link costuma já estar logado. */
export default async function ConfirmEmailPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <ConfirmEmailForm token={token} />;
}
