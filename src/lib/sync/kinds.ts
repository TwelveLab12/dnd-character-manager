/**
 * Les sortes de documents synchronisés (docs/adr/0076), à part de leur schéma : un module qui ne
 * fait que les nommer (un store, un fournisseur) n'emporte pas Zod.
 */
export const CHARACTER_KIND = "character";
export const SPELL_KIND = "spell";

export type DocumentKind = typeof CHARACTER_KIND | typeof SPELL_KIND;
