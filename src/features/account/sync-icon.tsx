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
        status === "syncing" && "motion-safe:animate-spin",
        status === "error" && "text-destructive",
        className,
      )}
    />
  );
}
