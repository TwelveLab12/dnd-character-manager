import {
  CloudAlert,
  CloudCheck,
  CloudOff,
  CloudUpload,
  RefreshCw,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { SyncIndicatorStatus } from "./sync-indicator";

// Une forme par état : la couleur de l'erreur n'est qu'un renfort (RGAA 3.1).
const ICONS: Record<SyncIndicatorStatus, LucideIcon> = {
  consent: CloudUpload,
  syncing: RefreshCw,
  offline: CloudOff,
  error: CloudAlert,
  skipped: TriangleAlert,
  synced: CloudCheck,
};

/** L'icône d'un état de la synchronisation, décorative : son texte est donné à côté. */
export function SyncIcon({
  status,
  className,
}: {
  status: SyncIndicatorStatus;
  className?: string;
}) {
  const Icon = ICONS[status];
  return (
    <Icon
      aria-hidden
      className={cn(
        // Cinq tours au plus (WCAG 2.2.2) : une passe sans fin ne fait pas tourner l'icône sans fin.
        // Elle repart à chaque passe, l'icône étant remontée à chaque changement d'état.
        status === "syncing" && "motion-safe:animate-[spin_1s_linear_5]",
        status === "error" && "text-destructive",
        className,
      )}
    />
  );
}
