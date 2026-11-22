/**
 * Firebase Remote Config wiring (web SDK): fetches `active_marker_set` on
 * start. The value is INERT — one national set ships with the app, so the
 * fetched ID never narrows anything. Offline — or with no Firebase project
 * configured — the in-app default answers, and the game stays fully
 * playable offline.
 */
import { firebaseConfig, isFirebaseConfigured } from "./firebase.js";
import { ACTIVE_SET_PARAM, DEFAULT_MARKER_SET_ID } from "./marker-sets.js";

export type SetIdSource = "remote" | "default";

export interface FetchedSetId {
  id: string;
  source: SetIdSource;
}

/** Reject `p` after `ms`; a late rejection is swallowed, never unhandled. */
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("remote config timeout")), ms);
  });
  return Promise.race([
    p.then(
      (v) => {
        if (timer) clearTimeout(timer);
        return v;
      },
      (err: unknown) => {
        if (timer) clearTimeout(timer);
        throw err;
      },
    ),
    timeout,
  ]);
}

async function fetchRemoteSetId(): Promise<string | null> {
  const [{ initializeApp, getApp, getApps }, rc] = await Promise.all([
    import("firebase/app"),
    import("firebase/remote-config"),
  ]);
  const c = firebaseConfig();
  const app =
    getApps().length > 0
      ? getApp()
      : initializeApp({
          apiKey: c.apiKey,
          authDomain: c.authDomain,
          projectId: c.projectId,
          appId: c.appId,
        });
  const config = rc.getRemoteConfig(app);
  config.settings.minimumFetchIntervalMillis = 3600000;
  config.defaultConfig = { [ACTIVE_SET_PARAM]: DEFAULT_MARKER_SET_ID };
  await rc.fetchAndActivate(config);
  const v = rc.getValue(config, ACTIVE_SET_PARAM).asString().trim();
  return v === "" ? null : v;
}

/**
 * Resolve the active set ID: Remote Config when reachable, else the in-app
 * default. Never throws and never blocks boot past `timeoutMs`.
 */
export async function fetchActiveMarkerSetId(
  timeoutMs = 4000,
): Promise<FetchedSetId> {
  if (!isFirebaseConfigured()) {
    return { id: DEFAULT_MARKER_SET_ID, source: "default" };
  }
  try {
    const id = await withTimeout(fetchRemoteSetId(), timeoutMs);
    if (id) return { id, source: "remote" };
  } catch {
    // Offline, timed out, or fetch failed: fall through to the default.
  }
  return { id: DEFAULT_MARKER_SET_ID, source: "default" };
}
