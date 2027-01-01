import { avatarColor, initial } from "../lib/avatar";
import type { Person } from "../lib/socialTypes";
import Icon from "./Icon";

/** Decorative: the name always appears beside it. */
export function Avatar({ person }: { person: Pick<Person, "id" | "name"> }) {
  return (
    <span className="ms-avatar" aria-hidden="true" style={{ backgroundColor: avatarColor(person.id) }}>
      {initial(person.name)}
    </span>
  );
}

/** Two people in the space of one avatar, so group rows line up with friend rows. Invitations list nobody yet. */
export function GroupAvatar({ people }: { people: Person[] }) {
  return (
    <span className="ms-group-avatar" data-count={Math.min(people.length, 2)} aria-hidden="true">
      {!people.length && <Icon name="users" size={21} />}
      {people.slice(0, 2).map((p) => (
        <Avatar key={p.id} person={p} />
      ))}
    </span>
  );
}
