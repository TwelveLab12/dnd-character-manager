import type { LocalCounts } from "@/lib/sync/consent";
import { CHARACTER_KIND, SPELL_KIND, type DocumentKind } from "@/lib/sync/kinds";

/** Les sortes synchronisées telles que le joueur les nomme, dans l'ordre où on les cite. */
const NOUNS: readonly { kind: DocumentKind; one: string; many: string }[] = [
  { kind: CHARACTER_KIND, one: "personnage", many: "personnages" },
  { kind: SPELL_KIND, one: "sort", many: "sorts" },
];

const nounsOf = (kind: DocumentKind) => NOUNS.find((noun) => noun.kind === kind)!;

const joined = (parts: readonly string[]) => parts.join(" et ");

/** Le nombre de documents, toutes sortes confondues : pour accorder la phrase qui les cite. */
export function totalOf(counts: LocalCounts): number {
  return Object.values(counts).reduce((total, count) => total + count, 0);
}

/** « Un personnage », « 3 sorts » : en début de phrase. */
export function countOf(kind: DocumentKind, count: number): string {
  const { one, many } = nounsOf(kind);
  return count === 1 ? `Un ${one}` : `${count} ${many}`;
}

/** « 4 personnages et un sort », ou `null` quand il n'y a rien de visible. */
export function contentOf(counts: LocalCounts): string | null {
  const parts = NOUNS.flatMap(({ kind, one, many }) => {
    const count = counts[kind] ?? 0;
    return count === 0 ? [] : [count === 1 ? `un ${one}` : `${count} ${many}`];
  });
  return parts.length > 0 ? joined(parts) : null;
}

/** « un personnage ou un sort » : l'une des sortes visibles, ou `null` quand il n'y en a aucune. */
export function anyOf(counts: LocalCounts): string | null {
  const parts = NOUNS.flatMap(({ kind, one }) => ((counts[kind] ?? 0) > 0 ? [`un ${one}`] : []));
  return parts.length > 0 ? parts.join(" ou ") : null;
}

/** « les personnages et les sorts » : les sortes citées, ou `null` quand il n'y en a aucune. */
export function kindsOf(matches: (kind: DocumentKind) => boolean): string | null {
  const parts = NOUNS.flatMap(({ kind, many }) => (matches(kind) ? [`les ${many}`] : []));
  return parts.length > 0 ? joined(parts) : null;
}
