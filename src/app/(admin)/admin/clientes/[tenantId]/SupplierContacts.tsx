import { Mail, MessageCircle } from "lucide-react";
import { maskPhone } from "@/lib/br-lead";
import type { SupplierContact } from "@/modules/client-profile/suppliers";

/** Contatos de uma empresa, com atalho de WhatsApp e e-mail. */
export function SupplierContacts({ contacts }: { contacts: SupplierContact[] }) {
  if (!contacts.length) return <p className="text-xs text-white/55">Sem contato cadastrado.</p>;
  const link = "inline-flex items-center gap-1 break-all underline";
  return (
    <ul className="space-y-2">
      {contacts.map((contact, index) => (
        <li key={`${contact.name}-${index}`} className="text-sm">
          <span className="text-white/90">{contact.name}</span>
          {contact.role && <span className="text-xs text-white/55"> · {contact.role}</span>}
          <span className="flex flex-wrap gap-x-3 text-xs text-white/70">
            {contact.phone && <a href={`https://wa.me/55${contact.phone}`} target="_blank" rel="noreferrer" className={link}><MessageCircle size={12} aria-hidden />{maskPhone(contact.phone)}</a>}
            {contact.email && <a href={`mailto:${contact.email}`} className={link}><Mail size={12} aria-hidden />{contact.email}</a>}
          </span>
        </li>
      ))}
    </ul>
  );
}
