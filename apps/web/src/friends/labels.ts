import type { Contact } from '@gloss/core/social';

// Only a connection ID is shared between two people. Keep it out of the
// ordinary display name and use it to tell otherwise identical recipients apart.
export function distinguish<T extends Contact>(people: T[]): T[] {
  const key = (person: Contact) => person.name.normalize('NFKC').toLowerCase();
  const counts = new Map<string, number>();
  for (const person of people) counts.set(key(person), (counts.get(key(person)) ?? 0) + 1);
  return people.map((person) =>
    counts.get(key(person)) === 1
      ? person
      : { ...person, name: person.name + ' · ' + person.id.slice(0, 6).toUpperCase() },
  );
}
