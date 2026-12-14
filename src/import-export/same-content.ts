import { deepEqual } from "./deep-equal";

interface DatedDocument {
  updatedAt?: string;
  deletedAt?: string;
}

/**
 * Deux versions d'un document ont-elles le même contenu, dates de synchronisation à part ? Un
 * fichier de sorts n'a en général pas de dates (docs/adr/0079) : les comparer ferait de chaque
 * réimport une mise à jour de toute la bibliothèque, renvoyée ensuite en entier au compte.
 */
export function sameContent<T extends DatedDocument>(a: T, b: T): boolean {
  const { updatedAt: _aUpdatedAt, deletedAt: _aDeletedAt, ...aContent } = a;
  const { updatedAt: _bUpdatedAt, deletedAt: _bDeletedAt, ...bContent } = b;
  return deepEqual(aContent, bContent);
}
