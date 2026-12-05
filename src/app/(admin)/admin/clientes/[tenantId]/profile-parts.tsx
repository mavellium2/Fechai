import Link from "next/link";
import { Mail, MessageCircle } from "lucide-react";
import { Card } from "@/components/ui/card";
import type { Person } from "@/modules/client-profile/people";
import { initialsOf } from "@/modules/client-profile/profile-view";
import { cn } from "@/lib/utils";

/** Peças dos dois perfis (cliente e pessoa). */

export const personKey = (person: Person) => (person.userId ?? person.id)!;
export const personHref = (base: string, person: Person) => `${base}?secao=equipe&pessoa=${encodeURIComponent(personKey(person))}`;

export function Avatar({ person, className }: { person: Person; className: string }) {
  return (
    <span aria-hidden className={cn("flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-iris font-semibold text-paper", className)}>
      {person.avatarUrl
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={person.avatarUrl} alt="" className="h-full w-full object-cover" />
        : initialsOf(person.name)}
    </span>
  );
}

export function ContactLinks({ person, className }: { person: Person; className?: string }) {
  if (!person.phone && !person.email) return null;
  const link = "inline-flex items-center gap-2 rounded-control border border-white/15 px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-white/10";
  return (
    <p className={cn("flex flex-wrap gap-2", className)}>
      {person.phone && <a href={`https://wa.me/55${person.phone}`} target="_blank" rel="noreferrer" className={link}><MessageCircle size={14} aria-hidden />WhatsApp</a>}
      {person.email && <a href={`mailto:${person.email}`} className={link}><Mail size={14} aria-hidden />E-mail</a>}
    </p>
  );
}

export function Block({ title, count, children }: { title: string; count?: number; children: React.ReactNode }) {
  return (
    <Card className="settings-surface min-w-0 p-5 lg:p-6">
      <h3 className="font-display mb-4 text-base font-semibold text-white">
        {title}{count ? <span className="ml-2 text-sm font-normal text-white/55">{count}</span> : null}
      </h3>
      {children}
    </Card>
  );
}

export function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="mb-1 text-xs text-white/55">{label}</dt>
      <dd className="break-words text-white/90">{children}</dd>
    </div>
  );
}

export function Missing({ href, action, children }: { href: string; action: string; children?: React.ReactNode }) {
  return <p className="text-sm text-white/60">{children} <Link href={href} className="underline">{action}</Link></p>;
}
