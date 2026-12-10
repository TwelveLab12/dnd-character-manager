const NAMESPACE = "dnd-character-manager";
const INITIAL_SCHEMA_VERSION = 1;

interface StorageEnvelope<T> {
  schemaVersion: number;
  data: T;
}

/** Ce que contient la clé d'une ressource : sa valeur, et si elle a pu être lue. */
export interface StoredValue<T> {
  data: T;
  /**
   * Faux quand la clé existe mais ne se lit pas : JSON corrompu, ou format plus récent que
   * l'application. `data` vaut alors `fallback`, et écrire par-dessus détruirait ces données.
   */
  readable: boolean;
}

function browserStorage(): Storage | null {
  return typeof window === "undefined" ? null : window.localStorage;
}

export interface LocalStorageClientOptions<T> {
  /** Version courante du format de cette ressource (1 par défaut). */
  schemaVersion?: number;
  /** Convertit des données d'une version antérieure vers le format courant. Sans migration, une
   * version différente est ignorée (repli sur `fallback`). */
  migrate?: (data: unknown, fromVersion: number) => T;
  /** Le stockage à utiliser : `window.localStorage` par défaut (rien côté serveur). Un autre
   * stockage simule un second appareil dans les tests. */
  storage?: Storage;
}

/**
 * Accès centralisé à `localStorage` pour une ressource donnée : clé namespacée et versionnée,
 * enveloppe `{ schemaVersion, data }` (pour permettre des migrations futures), parsing JSON
 * défensif, garde SSR. Voir docs/adr/0002-repository-pattern-localstorage-v1.md.
 *
 * Évolution du format : chaque ressource déclare sa version ; des données plus anciennes sont
 * migrées à la lecture puis réécrites au format courant — jamais abandonnées. Le `v1` de la clé
 * est l'espace de nommage d'origine, pas la version du format (voir docs/adr/0023).
 */
export class LocalStorageClient<T> {
  private readonly key: string;
  private readonly fallback: T;
  private readonly schemaVersion: number;
  private readonly migrate?: (data: unknown, fromVersion: number) => T;
  private readonly storage: Storage | undefined;

  constructor(resource: string, fallback: T, options: LocalStorageClientOptions<T> = {}) {
    this.key = `${NAMESPACE}:v1:${resource}`;
    this.fallback = fallback;
    this.schemaVersion = options.schemaVersion ?? INITIAL_SCHEMA_VERSION;
    this.migrate = options.migrate;
    this.storage = options.storage;
  }

  private target(): Storage | null {
    return this.storage ?? browserStorage();
  }

  read(): T {
    return this.inspect().data;
  }

  /** Comme `read`, et dit en plus si les données ont pu être lues (voir `StoredValue`). */
  inspect(): StoredValue<T> {
    const storage = this.target();
    const raw = storage?.getItem(this.key);
    if (!raw) {
      return { data: this.fallback, readable: true };
    }
    try {
      const parsed = JSON.parse(raw) as StorageEnvelope<unknown>;
      if (parsed.schemaVersion === this.schemaVersion) {
        return { data: parsed.data as T, readable: true };
      }
      if (this.migrate && parsed.schemaVersion < this.schemaVersion) {
        const migrated = this.migrate(parsed.data, parsed.schemaVersion);
        this.write(migrated);
        return { data: migrated, readable: true };
      }
      return { data: this.fallback, readable: false };
    } catch {
      return { data: this.fallback, readable: false };
    }
  }

  /** Supprime la ressource (la prochaine lecture rend `fallback`). */
  remove(): void {
    this.target()?.removeItem(this.key);
  }

  write(data: T): void {
    const envelope: StorageEnvelope<T> = { schemaVersion: this.schemaVersion, data };
    this.target()?.setItem(this.key, JSON.stringify(envelope));
  }
}
