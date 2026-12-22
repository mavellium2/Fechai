import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { readTotpChallenge } from "@/modules/auth/totp-challenge";
import { GoogleVerificationForm } from "./GoogleVerificationForm";

export const metadata: Metadata = {
  title: "Verificação em duas etapas",
  robots: { index: false },
};

export default async function GoogleVerificationPage() {
  const challenge = await readTotpChallenge("google");
  if (!challenge) redirect("/login?error=totp_expired");
  return <GoogleVerificationForm />;
}
