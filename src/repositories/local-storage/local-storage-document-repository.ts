import { nextUpdatedAt, UNDATED_AT } from "@/domain/document-clock";
import { remoteVersionWins, type LocalDocuments, type SyncedDocument } from "@/lib/sync/documents";
import type { UpsertManyResult } from "../contracts/upsert-many-result";
import type { LocalStorageClient } from "./local-storage-client";

/** Un document tel que l'appareil le garde : sa date peut manquer (sorts, docs/adr/0079). */
export interface StoredDocument {
  id: string;
  updatedAt?: string;
  deletedAt?: string;
}

/** Le même document vu par la synchronisation, qui a toujours besoin d'une date. */
type Dated<T> = T & SyncedDocument;

function dated<T extends StoredDocument>(document: T): Dated<T> {
  return { ...document, updatedAt: document.updatedAt ?? UNDATED_AT };
}

const isLive = (document: StoredDocument) => document.deletedAt === undefined;

/** Retire la suppression logique : un document enregistré ou importé est visible. */
export function withoutDeletion<T extends StoredDocument>(document: T): T {
  const { deletedAt: _deletedAt, ...rest } = document;
  // `deletedAt` est facultatif : le document sans lui reste un `T`, ce que le type ne sait pas dire.
  return rest as unknown as T;
}

export interface LocalStorageDocumentOptions<T> {
  /** Nom de la ressource dans les messages d'erreur : « personnages », « sorts ». */
  label: string;
  /** Un import identique à la version de l'appareil n'est pas réécrit. */
  isIdentical: (stored: T, incoming: T) => boolean;
  /** L'horloge de l'appareil, réglable dans les tests. */
  now?: () => Date;
}

/**
 * Une collection de documents synchronisés dans `localStorage` (docs/adr/0075 et 0078) : suppression
 * logique, dates toujours croissantes, import qui compte comme une modification, version reçue du
 * serveur écrite telle quelle. Chaque repository y ajoute ce qui lui est propre.
 */
export abstract class LocalStorageDocumentRepository<
  T extends StoredDocument,
> implements LocalDocuments<Dated<T>> {
  protected readonly store: LocalStorageClient<T[]>;
  private readonly label: string;
  private readonly isIdentical: (stored: T, incoming: T) => boolean;
  private readonly now: () => Date;
  private readonly localWriteListeners = new Set<() => void>();

  constructor(
    store: LocalStorageClient<T[]>,
    { label, isIdentical, now = () => new Date() }: LocalStorageDocumentOptions<T>,
  ) {
    this.store = store;
    this.label = label;
    this.isIdentical = isIdentical;
    this.now = now;
  }

  /** Date d'une modification locale : toujours après la version enregistrée (docs/adr/0078). */
  protected stamp(previous: T): string {
    return nextUpdatedAt(previous.updatedAt, this.now());
  }

  /** La position d'un document visible, ou -1. */
  protected liveIndex(documents: readonly T[], id: string): number {
    return documents.findIndex((existing) => existing.id === id && isLive(existing));
  }

  /**
   * Prévient après chaque écriture faite sur l'appareil (création, modification, import,
   * suppression) : la synchronisation sait alors qu'il y a quelque chose à envoyer. Une version
   * reçue du serveur (`applyRemote`) ne prévient pas : elle n'a rien à renvoyer.
   */
  onLocalWrite(listener: () => void): () => void {
    this.localWriteListeners.add(listener);
    return () => this.localWriteListeners.delete(listener);
  }

  protected writeLocal(documents: T[]): void {
    this.store.write(documents);
    for (const listener of this.localWriteListeners) listener();
  }

  async list(): Promise<T[]> {
    return this.store.read().filter(isLive);
  }

  async getById(id: string): Promise<T | null> {
    const documents = this.store.read();
    return documents[this.liveIndex(documents, id)] ?? null;
  }

  /**
   * Import (docs/adr/0075, règle d, précisée par docs/adr/0078) : un document qui en remplace un de
   * l'appareil, supprimé compris, compte comme une modification faite à cet instant, pour qu'une
   * sauvegarde restaure sur tous les appareils du compte. Un document identique n'est pas réécrit ;
   * un document nouveau garde sa date, ou son absence de date. Un document importé n'est jamais supprimé.
   */
  async upsertMany(documents: T[]): Promise<UpsertManyResult> {
    const byId = new Map(this.store.read().map((document) => [document.id, document]));
    let added = 0;
    let updated = 0;
    let skipped = 0;
    for (const incoming of documents) {
      const document = withoutDeletion(incoming);
      const existing = byId.get(document.id);
      if (!existing) {
        byId.set(document.id, document);
        added += 1;
      } else if (isLive(existing) && this.isIdentical(existing, document)) {
        skipped += 1;
      } else {
        byId.set(document.id, { ...document, updatedAt: this.stamp(existing) });
        // Un document supprimé qui revient est, pour le joueur, ajouté à sa liste.
        if (isLive(existing)) updated += 1;
        else added += 1;
      }
    }
    if (added + updated > 0) this.writeLocal([...byId.values()]);
    return { added, updated, skipped };
  }

  /** Suppression logique (docs/adr/0075, règle a) : le document reste, marqué supprimé. */
  async delete(id: string): Promise<void> {
    const documents = this.store.read();
    const index = this.liveIndex(documents, id);
    const existing = documents[index];
    if (!existing) return;
    const at = this.stamp(existing);
    const next = [...documents];
    next[index] = { ...existing, updatedAt: at, deletedAt: at };
    this.writeLocal(next);
  }

  // --- Synchronisation (docs/adr/0078) : hors du contrat des stores, réservé au moteur. ---------

  async inspectAll(): Promise<{ documents: Dated<T>[]; readable: boolean }> {
    const { data, readable } = this.store.inspect();
    return { documents: data.map(dated), readable };
  }

  async applyRemote(document: Dated<T>): Promise<boolean> {
    const { data: documents, readable } = this.store.inspect();
    if (!readable) {
      throw new Error(`Stockage local des ${this.label} illisible : rien n'est écrit par-dessus.`);
    }
    const index = documents.findIndex((existing) => existing.id === document.id);
    const existing = documents[index];
    if (!remoteVersionWins(existing && dated(existing), document)) return false;
    // Telle quelle, `updatedAt` compris : passer par une écriture locale en ferait une modification.
    const next = [...documents];
    if (existing) next[index] = document;
    else next.push(document);
    this.store.write(next);
    return true;
  }
}
