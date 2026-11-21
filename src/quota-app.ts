/**
 * Sprint 2 quota project connection for Plaque & Torch cloud calls.
 *
 * A SECOND FirebaseApp instance ("quota") used ONLY for AI calls
 * (storyteller TTS, reward-card art, cloud quest linking, Maps
 * grounding test, cloud quiz fallback), so they consume the Sprint 2
 * quota project's quota instead of the live project's free tier.
 * Hosting stays on `plaque-and-torch` — this module never touches it.
 *
 * Config is read from `quota-firebase-config.json` at the repo root
 * (bundled at build time); the values are never hard-coded here. The
 * reCAPTCHA Enterprise site key comes from
 * `VITE_QUOTA_APPCHECK_SITE_KEY` via `import.meta.env` — also never
 * hard-coded. Without a valid App Check token the quota backend 401s
 * ("Firebase App Check token is invalid" — the Booth's Nov 20 lesson),
 * so App Check is wired here from the start.
 *
 * The quota project is DELETED Mon Nov 23, 2026 at midnight PT. See
 * `QUOTA-POINTBACK.md` for the exact steps to point AI calls back at
 * `plaque-and-torch` afterwards.
 */

import { initializeApp, type FirebaseApp } from "firebase/app";
import {
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
  type AppCheck,
} from "firebase/app-check";
import { getAI, GoogleAIBackend, type AI } from "firebase/ai";
import quotaConfig from "../quota-firebase-config.json";

declare global {
  interface Window {
    FIREBASE_APPCHECK_DEBUG_TOKEN?: boolean | string;
  }
}

/** Sprint 2 quota project id. Cloud requests carry this in the URL path. */
export const QUOTA_PROJECT_ID = "fbailogic26vrt-3073";

export interface QuotaHandles {
  app: FirebaseApp;
  ai: AI;
  appCheck: AppCheck | null;
}

/** True when the staged quota config has the fields AI calls need. */
export function isQuotaConfigured(): boolean {
  const cfg = quotaConfig as Partial<Record<string, unknown>>;
  return (
    typeof cfg.apiKey === "string" &&
    cfg.apiKey.length > 0 &&
    typeof cfg.projectId === "string" &&
    cfg.projectId.length > 0 &&
    typeof cfg.appId === "string" &&
    cfg.appId.length > 0
  );
}

let cached: QuotaHandles | null = null;

/**
 * Initialize the quota app exactly once. Throws only when called
 * without configuration — callers must check `isQuotaConfigured()`
 * first and degrade gracefully (cloud features never block the game).
 * A missing App Check site key, or a non-DOM caller (Node, tests)
 * where reCAPTCHA cannot run, never throws either: the handle comes
 * back with `appCheck: null` and the cloud call degrades to its
 * offline fallback if the backend rejects it.
 */
export function getQuotaAI(): QuotaHandles {
  if (cached) return cached;

  if (!isQuotaConfigured()) {
    throw new Error(
      "Quota project is not configured. See QUOTA-POINTBACK.md.",
    );
  }

  // Named instance: the default app (if ever configured) is owned by
  // firebase.ts / remote-config.ts.
  const app = initializeApp(quotaConfig, "quota");

  // App Check (reCAPTCHA Enterprise), mirroring the Booth's quota app:
  // the quota backend rejects AI calls without a valid token. The
  // `typeof window` guard keeps Node callers (tests) safe; in a
  // browser this behaves exactly like the live app's block.
  let appCheck: AppCheck | null = null;
  const siteKey = import.meta.env.VITE_QUOTA_APPCHECK_SITE_KEY as
    | string
    | undefined;
  if (import.meta.env.DEV && typeof window !== "undefined") {
    window.FIREBASE_APPCHECK_DEBUG_TOKEN =
      (import.meta.env.VITE_APPCHECK_DEBUG_TOKEN as string | undefined) ||
      true;
  }
  // App Check needs a DOM (the provider injects the reCAPTCHA
  // script at init). Non-DOM callers skip it and keep a standing
  // handle with `appCheck: null`.
  if (siteKey && typeof document !== "undefined") {
    appCheck = initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(siteKey),
      isTokenAutoRefreshEnabled: true,
    });
  } else if (!siteKey && !import.meta.env.DEV) {
    console.warn(
      "[plaque-torch] VITE_QUOTA_APPCHECK_SITE_KEY is unset; quota cloud calls need a reCAPTCHA Enterprise site key in production.",
    );
  }

  // Firebase AI Logic, Gemini Developer API backend. Limited-use App
  // Check tokens (replay protection) whenever App Check is active.
  const ai = getAI(app, {
    backend: new GoogleAIBackend(),
    useLimitedUseAppCheckTokens: appCheck !== null,
  });

  cached = { app, ai, appCheck };
  return cached;
}
