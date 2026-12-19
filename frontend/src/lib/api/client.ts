import type { AdminSessionStatus } from "./types";

export const SUPABASE_URL = String(import.meta.env.VITE_SUPABASE_URL || "").replace(/\/$/, "");
export const SUPABASE_ANON_KEY = String(import.meta.env.VITE_SUPABASE_ANON_KEY || "");
export const FALLBACK_WA_NUMBER = String(import.meta.env.VITE_WA_NUMBER || "62818575645");

const FUNCTIONS_BASE_URL = String(import.meta.env.VITE_SUPABASE_FUNCTIONS_URL || "")
  .replace(/\/$/, "");
export const FUNCTIONS_BASE = FUNCTIONS_BASE_URL ||
  (typeof window !== "undefined" ? `${window.location.origin}/api` : `${SUPABASE_URL}/functions/v1`);
export const PREORDER_FUNCTION = `${FUNCTIONS_BASE}/send-preorder`;
const ADMIN_FUNCTION = `${FUNCTIONS_BASE}/admin`;

export function isSupabaseConfigured(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
}

export function hasSupabaseConfig(): boolean {
  return isSupabaseConfigured();
}

export function supabaseHeaders(accessToken?: string): HeadersInit {
  return {
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${accessToken || SUPABASE_ANON_KEY}`,
    "Content-Type": "application/json",
  };
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

export function parseContentRangeTotal(value: string | null): number | null {
  if (!value) return null;
  const match = /^(?:\d+-\d+|\*)\/(\d+|\*)$/.exec(value.trim());
  if (!match) return null;
  const total = match[1];
  return total === "*" ? null : Number(total);
}

export function extractErrorMessage(data: unknown, fallback: string): string {
  if (typeof data === "string" && data.trim()) return data.trim();
  if (data && typeof data === "object" && !Array.isArray(data)) {
    const details = data as Record<string, unknown>;
    const parts = [
      details.message,
      details.error,
      details.error_description,
      details.details,
      details.hint,
      details.code ? `[Code: ${details.code}]` : null,
    ].filter(Boolean);
    if (parts.length > 0) return parts.map(String).join(" — ");
  }
  return fallback;
}

function readCookie(name: string): string {
  if (typeof document === "undefined") return "";
  const prefix = `${name}=`;
  for (const part of document.cookie.split(";")) {
    const chunk = part.trim();
    if (chunk.startsWith(prefix)) {
      return decodeURIComponent(chunk.slice(prefix.length));
    }
  }
  return "";
}

function adminCsrfToken(): string {
  const token = readCookie("fm_csrf");
  if (!token) throw new Error("Token keamanan tidak tersedia. Silakan muat ulang halaman.");
  return token;
}

export async function adminCall(
  action: string,
  payload: Record<string, unknown> = {}
): Promise<{ status: number; data: Record<string, unknown>; headers: Headers }> {
  if (!isSupabaseConfigured()) {
    throw new Error("Supabase belum dikonfigurasi");
  }

  const res = await fetch(ADMIN_FUNCTION, {
    method: "POST",
    credentials: "include",
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      "Content-Type": "application/json",
      "X-CSRF-Token": action === "proxy" || action === "touch" ? adminCsrfToken() : "",
    },
    body: JSON.stringify({ action, ...payload }),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && action !== "login" && action !== "logout") {
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("fm:admin-expired", {
          detail: { reason: data.reason === "idle" ? "idle" : "none" },
        })
      );
    }
  }
  return { status: res.status, data, headers: res.headers };
}

export async function statusAdminSession(): Promise<AdminSessionStatus> {
  if (!isSupabaseConfigured()) {
    return { authenticated: false, isAdmin: false };
  }
  try {
    const { data } = await adminCall("status");
    return {
      authenticated: data.authenticated === true,
      isAdmin: data.isAdmin === true,
      reason: data.reason === "idle" ? "idle" : "none",
    };
  } catch {
    return { authenticated: false, isAdmin: false };
  }
}

export async function touchAdminSession(): Promise<void> {
  if (!isSupabaseConfigured()) return;
  try {
    await adminCall("touch");
  } catch {
    // 401 sudah memicu event fm:admin-expired di adminCall.
  }
}

export async function signInAdmin(email: string, password: string): Promise<void> {
  if (!isSupabaseConfigured()) {
    throw new Error("Supabase belum dikonfigurasi");
  }

  const { status, data } = await adminCall("login", { email, password });
  if (status !== 200) {
    throw new Error(
      typeof data.message === "string" ? data.message : "Login Supabase gagal"
    );
  }
}

export async function signOutAdmin(): Promise<void> {
  if (!isSupabaseConfigured()) return;
  try {
    await adminCall("logout");
  } catch {
    return;
  }
}

export async function adminRequest(
  method: string,
  path: string,
  opts: { query?: string; body?: unknown; prefer?: string } = {}
): Promise<any> {
  const queryIndex = path.indexOf("?");
  const cleanPath = (queryIndex >= 0 ? path.slice(0, queryIndex) : path).trim();
  const pathQuery = queryIndex >= 0 ? path.slice(queryIndex + 1).trim() : "";
  const optionQuery = (opts.query || "").replace(/^\?/, "").trim();
  const query = [pathQuery, optionQuery].filter(Boolean).join("&");
  const { status, data } = await adminCall("proxy", {
    method,
    path: cleanPath,
    query,
    body: opts.body !== undefined ? opts.body : null,
    prefer: opts.prefer || "",
  });

  if (status === 401) {
    throw new Error("Sesi admin sudah kadaluarsa. Silakan login kembali.");
  }
  if (status >= 400) {
    const fallback = status === 403 ? "Akses admin ditolak." : "Gagal memproses permintaan admin.";
    throw new Error(extractErrorMessage(data, fallback));
  }

  return data;
}
