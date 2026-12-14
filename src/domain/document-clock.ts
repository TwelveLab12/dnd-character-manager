/**
 * Date d'une modification locale d'un document synchronisé (docs/adr/0078) : l'heure de l'appareil,
 * mais toujours après la version qu'on modifie.
 *
 * « La plus récente gagne » compare les dates des appareils (docs/adr/0075). Un appareil en retard
 * d'horloge qui vient de recevoir une version datée de 12 h 05 et la modifie à 12 h 01 (son heure)
 * produirait une version « plus ancienne » que celle qu'il a vue : elle ne partirait jamais, ou le
 * serveur l'ignorerait. Avec un millième de seconde de plus que la version précédente, une
 * modification gagne toujours sur la version dont elle part.
 */
export function nextUpdatedAt(previous: string | undefined, now: Date = new Date()): string {
  const previousMs = previous === undefined ? Number.NaN : Date.parse(previous);
  const nowMs = now.getTime();
  if (Number.isNaN(previousMs) || nowMs > previousMs) return new Date(nowMs).toISOString();
  return new Date(previousMs + 1).toISOString();
}

/**
 * La date d'un document qui n'en a pas (docs/adr/0079) : avant toute date réelle, et la même sur tous
 * les appareils. Un document sans date perd donc contre toute version datée, et deux copies
 * identiques sans date sont déjà à jour. Calculée à la lecture : un champ facultatif ne demande pas
 * de migration (docs/adr/0023). Le stockage ne la porte que pour une version reçue du serveur.
 */
export const UNDATED_AT = "1970-01-01T00:00:00.000Z";

/** Compare deux dates de documents : négatif si `a` est plus ancienne, 0 si égales. */
export function compareUpdatedAt(a: string, b: string): number {
  return Date.parse(a) - Date.parse(b);
}
