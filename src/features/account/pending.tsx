import { Loader2 } from "lucide-react";

// Un bouton en attente reste focalisable (`aria-disabled` plutôt que `disabled`, qui ferait perdre
// le focus) mais se voit inactif.
export const WAITING = "aria-disabled:cursor-not-allowed aria-disabled:opacity-60";

/** L'icône d'attente d'un bouton, à la place de la sienne. */
export function PendingIcon({ visible }: { visible: boolean }) {
  return visible ? <Loader2 aria-hidden className="motion-safe:animate-spin" /> : null;
}
