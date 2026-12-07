/**
 * Auth helper — reads from 'aivory_auth' localStorage key
 * (shared session set by the homepage login modal)
 */
import { clearAuthCookies } from "./accessCookies";
import { isLocalDev } from "./localDev";

const STORAGE_KEY = "aivory_auth";
const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || process.env.NEXT_PUBLIC_BACKEND_URL || '';

export interface User {
  user_id: string;
  email: string;
  account_type: "free" | "demo" | "partner" | "superadmin";
  company_name?: string;
  created_at: string;
  tier: "free" | "snapshot" | "blueprint" | "enterprise";
  is_subscribed: boolean;
  has_diagnostic: boolean;
  has_snapshot: boolean;
  has_blueprint: boolean;
  credits: number;
  credits_max: number;
  token?: string;
  allowed_modules?: string[];
}

export function isAuthenticated(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return false;
    const s = JSON.parse(raw);
    return Boolean(s?.access_token);
  } catch { return false; }
}

export function getUser(): User | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw);
    const u = s?.user;
    const token = s?.access_token;
    if (!u) return null;
    const meta = u.user_metadata || {};
    return {
      user_id: u.id || "",
      email: u.email || "",
      account_type: meta.account_type || "free",
      company_name: meta.company_name,
      created_at: u.created_at || new Date().toISOString(),
      tier: meta.tier || "free",
      is_subscribed: Boolean(meta.is_subscribed),
      has_diagnostic: Boolean(meta.has_diagnostic),
      has_snapshot: Boolean(meta.has_snapshot),
      has_blueprint: Boolean(meta.has_blueprint),
      allowed_modules: meta.allowed_modules,
      credits: Number(meta.credits || 0),
      credits_max: Number(meta.credits_max || 0),
      token,
    };
  } catch { return null; }
}

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw)?.access_token ?? null;
  } catch { return null; }
}

export function isAdmin(): boolean {
  const u = getUser();
  return u?.account_type === "superadmin";
}

/**
 * Every other module in this app treats localStorage as a write-through
 * cache keyed globally (not per-account) — deep diagnostic/blueprint/roadmap
 * results, workflow drafts. Logout sweeps every "aivory_"-prefixed key to
 * catch current and future caches without hand-listing each one.
 *
 * Chat threads (`aivory_chat_sessions*`) and the console thread pointer
 * (`console_session_id*`) are EXCLUDED from the sweep: both are namespaced
 * per user id (see lib/userScopedStorage), so a different login on a shared
 * device already gets its own empty store instead of the previous account's
 * threads. Deleting them here is what used to wipe every conversation on
 * logout ("chat tidak terekam") — and, worse, it also cleared the inline
 * pendingApproval state that hides approvals from the rail, which is why
 * the rail only showed pending rows after a relogin.
 */
function clearLocalCaches() {
  const keysToRemove: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key || !key.startsWith("aivory_")) continue;
    if (key === "aivory_chat_sessions" || key.startsWith("aivory_chat_sessions__u_")) continue;
    // The language choice is a device preference, not account data: keeping it
    // means the session-expired notice and the next login stay in that language.
    if (key === "aivory_locale") continue;
    keysToRemove.push(key);
  }
  keysToRemove.forEach((key) => localStorage.removeItem(key));
}

/** Window event fired when the backend declares the session dead mid-use
 *  (refresh explicitly rejected). `SessionExpiredNotice` shows the
 *  "sesi telah berakhir" modal on it — previously the user was redirected
 *  away in silence and met a login screen with zero context. */
export const SESSION_EXPIRED_EVENT = 'aivory:session-expired'

/** sessionStorage reason left for the sign-in notice: 'expired' vs a plain
 *  signed-out visit. sessionStorage (not localStorage) so the reason never
 *  leaks into another tab or survives longer than this navigation. */
const SESSION_END_REASON_KEY = 'aivory_session_ended'

export function readSessionEndReason(): 'expired' | null {
  if (typeof window === 'undefined' || typeof sessionStorage === 'undefined') return null
  try {
    return sessionStorage.getItem(SESSION_END_REASON_KEY) === 'expired' ? 'expired' : null
  } catch {
    return null
  }
}

export function clearSessionEndReason(): void {
  if (typeof window === 'undefined' || typeof sessionStorage === 'undefined') return
  try {
    sessionStorage.removeItem(SESSION_END_REASON_KEY)
  } catch {
    // Non-fatal: worst case the notice shows "expired" copy once more.
  }
}

/** Fire-and-forget: ask the backend to delete this session so the refresh
 *  token stops working server-side too (the landing's logout already does).
 *  `keepalive` lets the request finish even though logout navigates away
 *  right after; a failure only means the session ages out on its own. */
function revokeServerSession() {
  try {
    const refreshToken = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}")?.refresh_token;
    if (!refreshToken || typeof fetch !== "function") return;
    fetch(`${API_BASE_URL}/api/v1/auth/logout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: refreshToken }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Unreadable session blob: nothing to revoke.
  }
}

/** Legacy cross-port copies of the token that don't carry the "aivory_"
 *  prefix clearLocalCaches sweeps. */
const LEGACY_AUTH_KEYS = ["auth_token", "user_data", "user_id"];

export function logout(reason: 'manual' | 'expired' = 'manual') {
  if (typeof window !== "undefined") {
    // Local dev has no real session to expire, and clearing here would wipe
    // the seeded diagnostic/blueprint data and raise the sign-in notice.
    if (reason === 'expired' && isLocalDev()) return;

    // An expired session is already dead server-side; revoking it again
    // would only add a failing request.
    if (reason === 'manual') revokeServerSession();
    clearLocalCaches();
    LEGACY_AUTH_KEYS.forEach((key) => localStorage.removeItem(key));
    // Server routes read the token from these cookies; leaving them meant
    // the dashboard still accepted it after sign-out until it expired.
    clearAuthCookies();
    window.dispatchEvent(new Event("authManager:logout"));
    if (reason === 'expired') {
      // Do NOT navigate away: the user may have unsent input worth copying,
      // and a silent redirect is exactly the missing-notification bug.
      // The modal (SessionExpiredNotice) takes over from here.
      try {
        sessionStorage.setItem(SESSION_END_REASON_KEY, 'expired')
      } catch {
        // Modal still appears via the event below, just with generic copy.
      }
      window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
      return;
    }
    try {
      sessionStorage.removeItem(SESSION_END_REASON_KEY)
    } catch {
      // Ignore: a stale reason only affects notice copy, nothing structural.
    }
    window.location.href = "/";
  }
}

export async function login(email: string, password: string) {
  const res = await fetch(`${API_BASE_URL}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || 'Login failed');
  }
  const data = await res.json();
  if (typeof window !== 'undefined') {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      access_token: data.tokens?.access_token,
      refresh_token: data.tokens?.refresh_token,
      user: { id: data.user?.user_id, email: data.user?.email, created_at: data.user?.created_at,
        user_metadata: { account_type: data.user?.account_type, tier: data.user?.tier, company_name: data.user?.company_name }
      },
    }));
    window.dispatchEvent(new Event("authManager:login"));
  }
  return data;
}
