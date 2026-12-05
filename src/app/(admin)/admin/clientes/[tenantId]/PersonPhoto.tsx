import { AvatarPicker } from "@/components/ui/avatar-picker";
import type { Person } from "@/modules/client-profile/people";
import { initialsOf } from "@/modules/client-profile/profile-view";
import { removePersonPhotoAction, updatePersonPhotoAction } from "./actions";
import { personKey } from "./profile-parts";

/** A foto da pessoa, trocável pelo admin. */
export function PersonPhoto({ tenantId, person, className }: { tenantId: string; person: Person; className?: string }) {
  const ref = { id: person.id, userId: person.userId };
  return (
    <AvatarPicker key={personKey(person)} url={person.avatarUrl} initials={initialsOf(person.name)} className={className}
      upload={updatePersonPhotoAction.bind(null, tenantId, ref)} remove={removePersonPhotoAction.bind(null, tenantId, ref)} />
  );
}
