import {
  FALLBACK_WA_NUMBER,
  SUPABASE_URL,
  adminRequest,
  isRecord,
  isSupabaseConfigured,
  supabaseHeaders,
} from "./client";
import type { HeroConfig, ProductCategoryItem } from "./types";

function isHeroConfig(value: unknown): value is HeroConfig {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const config = value as Record<string, unknown>;
  return (
    typeof config.eyebrow === "string" &&
    typeof config.headline === "string" &&
    typeof config.description === "string" &&
    typeof config.ctaText === "string" &&
    typeof config.ctaLink === "string" &&
    (config.bgImageUrl === undefined || typeof config.bgImageUrl === "string")
  );
}

export async function fetchHeroConfig(): Promise<HeroConfig | null> {
  if (!isSupabaseConfigured()) return null;

  try {
    const query = new URLSearchParams({
      key: "eq.hero_config",
      select: "value",
      limit: "1",
    });
    const response = await fetch(`${SUPABASE_URL}/rest/v1/site_settings?${query}`, {
      headers: supabaseHeaders(),
    });
    if (!response.ok) return null;

    const rows: unknown = await response.json();
    if (!Array.isArray(rows) || !isRecord(rows[0]) || !isHeroConfig(rows[0].value)) return null;
    return rows[0].value;
  } catch {
    return null;
  }
}

export async function updateHeroConfig(config: HeroConfig): Promise<void> {
  await adminRequest("POST", "/rest/v1/site_settings", {
    query: "on_conflict=key",
    body: { key: "hero_config", value: config, updated_at: new Date().toISOString() },
    prefer: "resolution=merge-duplicates,return=minimal",
  });
}

export const DEFAULT_PRODUCT_CATEGORIES: ProductCategoryItem[] = [
  { id: "keychain", name: "Keychain" },
  { id: "bag_charm", name: "Bag Charm" },
  { id: "gelang", name: "Gelang" },
];

export async function fetchProductCategories(): Promise<ProductCategoryItem[]> {
  if (!isSupabaseConfigured()) return DEFAULT_PRODUCT_CATEGORIES;

  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/app_settings?key=eq.product_categories&select=value&limit=1`,
      { headers: supabaseHeaders() }
    );
    if (!res.ok) return DEFAULT_PRODUCT_CATEGORIES;
    const data = await res.json();
    const rawValue = Array.isArray(data) ? data[0]?.value : "";
    if (!rawValue) return DEFAULT_PRODUCT_CATEGORIES;
    const parsed = typeof rawValue === "string" ? JSON.parse(rawValue) : rawValue;
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed
        .filter((item: any) => item && typeof item.name === "string" && item.name.trim())
        .map((item: any) => ({
          id: String(item.id || item.name).toLowerCase().replace(/[^a-z0-9]+/g, "-"),
          name: String(item.name).trim(),
        }));
    }
    return DEFAULT_PRODUCT_CATEGORIES;
  } catch {
    return DEFAULT_PRODUCT_CATEGORIES;
  }
}

export async function updateProductCategories(categories: ProductCategoryItem[]): Promise<void> {
  if (!isSupabaseConfigured()) return;

  const clean = categories.map(c => ({
    id: c.id.trim() || c.name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    name: c.name.trim(),
  })).filter(c => c.name);

  await adminRequest("POST", "/rest/v1/app_settings", {
    query: "on_conflict=key",
    prefer: "resolution=merge-duplicates",
    body: {
      key: "product_categories",
      value: JSON.stringify(clean),
      updated_at: new Date().toISOString(),
    },
  });
}

export async function fetchWhatsAppNumber(): Promise<string> {
  if (!isSupabaseConfigured()) return FALLBACK_WA_NUMBER;

  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/app_settings?key=eq.wa_number&select=value&limit=1`,
      { headers: supabaseHeaders() }
    );
    if (!res.ok) return FALLBACK_WA_NUMBER;
    const data = await res.json();
    const value = Array.isArray(data) ? data[0]?.value : "";
    return String(value || FALLBACK_WA_NUMBER).trim();
  } catch {
    return FALLBACK_WA_NUMBER;
  }
}

export async function updateWhatsAppNumber(value: string): Promise<void> {
  if (!isSupabaseConfigured()) return;

  const clean = value.trim();
  await adminRequest("POST", "/rest/v1/app_settings", {
    query: "on_conflict=key",
    prefer: "resolution=merge-duplicates",
    body: {
      key: "wa_number",
      value: clean,
      updated_at: new Date().toISOString(),
    },
  });
}
