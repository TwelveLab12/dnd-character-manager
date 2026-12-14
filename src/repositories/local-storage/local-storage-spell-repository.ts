import type { Spell } from "@/domain/spell";
import { sameContent } from "@/import-export/same-content";
import type { SpellRepository } from "../contracts/spell-repository";
import { LocalStorageClient } from "./local-storage-client";
import { LocalStorageDocumentRepository } from "./local-storage-document-repository";

/**
 * La bibliothèque de sorts de l'appareil (docs/adr/0079). Les dates (`updatedAt`, `deletedAt`) ne
 * changent pas la version du format : leur absence vaut « date inconnue » et « non supprimé ».
 */
export class LocalStorageSpellRepository
  extends LocalStorageDocumentRepository<Spell>
  implements SpellRepository
{
  /** `storage` et `now` simulent un autre appareil dans les tests. */
  constructor({ storage, now }: { storage?: Storage; now?: () => Date } = {}) {
    super(new LocalStorageClient<Spell[]>("spells", [], { storage }), {
      label: "sorts",
      isIdentical: sameContent,
      now,
    });
  }
}
