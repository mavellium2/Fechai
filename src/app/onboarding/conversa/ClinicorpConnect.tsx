"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ProfileView } from "@/modules/agent-profile/fields";
import type { ChatMessage } from "@/modules/onboarding-chat/session";

type Business = { id: string; name: string };

/** Credenciais vão direto ao servidor: não viram mensagem nem passam pela IA. */
export function ClinicorpConnect({
  onDone,
  onSkip,
}: {
  onDone: (message: ChatMessage, profile: ProfileView) => void;
  onSkip: () => void;
}) {
  const id = useId();
  const [form, setForm] = useState({ apiUser: "", apiToken: "", subscriberId: "", businessId: "" });
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/onboarding/clinicorp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, businessId: form.businessId || undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setError(data.error ?? "Não foi possível conectar. Tente de novo.");
      if (data.businesses) return setBusinesses(data.businesses);
      onDone(data.message, data.profile);
    } catch {
      setError("Sem conexão. Tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  const inputs = [
    { key: "apiUser", label: "Usuário API", type: "text" },
    { key: "apiToken", label: "Token API", type: "password" },
    { key: "subscriberId", label: "ID do assinante", type: "text" },
  ] as const;

  return (
    <form onSubmit={submit} aria-label="Conectar o Clinicorp" className="space-y-3 rounded-xl border border-ink/10 bg-white p-4">
      <p className="text-sm text-neutral">No Clinicorp, abra Gerenciar Assinatura › Acesso Externo e Integrações e copie os três dados.</p>
      {inputs.map(({ key, label, type }) => (
        <div key={key}>
          <label htmlFor={`${id}-${key}`} className="mb-1 block text-sm font-medium text-ink">{label}</label>
          <Input id={`${id}-${key}`} type={type} autoComplete="off" required value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
        </div>
      ))}
      {businesses.length > 0 && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-ink">Qual clínica é esta?</legend>
          {businesses.map((business) => (
            <label key={business.id} className="flex items-center gap-2 text-sm text-ink">
              <input type="radio" name={`${id}-business`} required className="accent-iris" checked={form.businessId === business.id} onChange={() => setForm({ ...form, businessId: business.id })} />
              {business.name}
            </label>
          ))}
        </fieldset>
      )}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" loading={busy} loadingLabel="Conectando">Conectar e puxar os dados</Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onSkip}>Agora não</Button>
      </div>
    </form>
  );
}
