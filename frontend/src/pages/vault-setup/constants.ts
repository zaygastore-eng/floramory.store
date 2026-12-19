import {
  Cake,
  Flower,
  Flower2,
  Gift,
  GraduationCap,
  Mail,
  PartyPopper,
  Wine,
  type LucideIcon,
} from "lucide-react";
import { MAX_VAULT_PHOTOS, type VaultHookId } from "@/lib/vaultDesign";

export interface PhotoSlot {
  url: string;
  preview: string;
}

export interface SlotProgress {
  percent: number;
  loaded: number;
  total: number;
}

export const HOOK_ICONS: Record<VaultHookId, LucideIcon> = {
  cake: Cake,
  rose: Flower2,
  graduation: GraduationCap,
  "gift-box": Gift,
  bouquet: Flower,
  envelope: Mail,
  celebration: Wine,
  confetti: PartyPopper,
};

export function emptyPhotoSlots(): PhotoSlot[] {
  return Array.from({ length: MAX_VAULT_PHOTOS }, () => ({ url: "", preview: "" }));
}
