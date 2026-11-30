/**
 * Firebase AI connection for Plaque & Torch cloud calls.
 *
 * Run Y point-back (Nov 23): the Sprint 2 quota project is DELETED, so
 * the AI handle below runs against the game's OWN project
 * `plaque-and-torch` (its free tier) instead. Hosting never moved — it
 * was always on `plaque-and-torch`.
 *
 * A SECOND FirebaseApp instance ("quota" — the historical instance name,
 * kept so every call site stays untouched) used ONLY for AI calls (cloud
 * quest linking, Maps grounding test, cloud quiz fallback). Config comes
 * from the same `VITE_FIREBASE_*` env vars `src/firebase.ts` reads —
 * never hard-coded here.
 *
 * No App Check: the live project has AI Logic enforcement OFF (verified
 * Run X3 — bare SDK calls serve), so the handle carries `appCheck: null`
 * and plain (non-limited-use) tokens by design.
 */

import { initializeApp, type FirebaseApp } from "firebase/app";
import type { AppCheck } from "firebase/app-check";
import { getAI, GoogleAIBackend, type AI } from "firebase/ai";

/** Live project id. Cloud requests carry this in the URL path. */
export const AI_PROJECT_ID = "plaque-and-torch";

export interface QuotaHandles {
  app: FirebaseApp;
  ai: AI;
  appCheck: AppCheck | null;
}

interface LiveConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
}

/**
 * Live config from the same `VITE_FIREBASE_*` env vars `src/firebase.ts`
 * reads. Static member access (not firebaseConfig()'s dynamic lookup),
 * matching this module's long-standing shape — and the shape the test
 * runner's env stubbing reaches.
 */
function liveConfig(): LiveConfig {
  return {
    apiKey: (import.meta.env.VITE_FIREBASE_API_KEY as string | undefined) ?? "",
    authDomain:
      (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined) ?? "",
    projectId:
      (import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined) ?? "",
    appId: (import.meta.env.VITE_FIREBASE_APP_ID as string | undefined) ?? "",
  };
}

/** True when the live config has the fields AI calls need. */
export function isQuotaConfigured(): boolean {
  const cfg = liveConfig();
  for (const v of [cfg.apiKey, cfg.projectId, cfg.appId]) {
    if (typeof v !== "string" || v.length === 0 || v === "placeholder") {
      return false;
    }
  }
  return true;
}

let cached: QuotaHandles | null = null;

/**
 * Initialize the AI app exactly once. Throws only when called
 * without configuration — callers must check `isQuotaConfigured()`
 * first and degrade gracefully (cloud features never block the game).
 */
export function getQuotaAI(): QuotaHandles {
  if (cached) return cached;

  if (!isQuotaConfigured()) {
    throw new Error(
      "Firebase AI is not configured (VITE_FIREBASE_* env). " +
        "See QUOTA-POINTBACK.md.",
    );
  }

  // Named instance: the default app (if ever configured) is owned by
  // firebase.ts / remote-config.ts.
  const cfg = liveConfig();
  const app = initializeApp(
    {
      apiKey: cfg.apiKey,
      authDomain: cfg.authDomain,
      projectId: cfg.projectId,
      appId: cfg.appId,
    },
    "quota",
  );

  // Firebase AI Logic, Gemini Developer API backend. No App Check on
  // the live project (enforcement OFF), so plain tokens.
  const ai = getAI(app, {
    backend: new GoogleAIBackend(),
    useLimitedUseAppCheckTokens: false,
  });

  cached = { app, ai, appCheck: null };
  return cached;
}
