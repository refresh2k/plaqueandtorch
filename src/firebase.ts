/**
 * Firebase app placeholder. Tonight: unconfigured by design (no project
 * exists yet — it lands with the Sprint 2 quota account on Thu Nov 19).
 * Tomorrow: fill `.env`, then wire AI Logic / App Check / rules through
 * the installed Firebase agent skills. `src/remote-config.ts` lazily imports
 * firebase/app + firebase/remote-config only when a project is configured.
 */

interface FirebasePlaceholders {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
}

function env(name: string): string {
  try {
    const v = (import.meta as unknown as { env?: Record<string, string> }).env?.[name];
    return v ?? "";
  } catch {
    return "";
  }
}

export function firebaseConfig(): FirebasePlaceholders {
  return {
    apiKey: env("VITE_FIREBASE_API_KEY"),
    authDomain: env("VITE_FIREBASE_AUTH_DOMAIN"),
    projectId: env("VITE_FIREBASE_PROJECT_ID"),
    appId: env("VITE_FIREBASE_APP_ID"),
  };
}

/** True only when a real project (not placeholders) is configured. */
export function isFirebaseConfigured(): boolean {
  const c = firebaseConfig();
  return (
    c.apiKey !== "" &&
    c.apiKey !== "placeholder" &&
    c.projectId !== "" &&
    c.projectId !== "placeholder"
  );
}
