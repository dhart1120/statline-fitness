/**
 * Testing tools (Settings → Testing, "pretend date/time"). Off unless VITE_TESTING_TOOLS=true,
 * e.g. in .env.development.local so only the dev server has them.
 */
export const testingTools = import.meta.env.VITE_TESTING_TOOLS === 'true';

/**
 * Whether to sign in and sync with Firestore. Production builds do whenever a key is set; the
 * dev server stays in local mode unless VITE_USE_CLOUD=true, so development can't touch real
 * account data by accident (docs/SPEC-dev-local-data.md).
 */
export function isCloudEnabled(o: { apiKey: string; prod: boolean; useCloudFlag: boolean }): boolean {
  return o.apiKey !== '' && (o.prod || o.useCloudFlag);
}

/** Dev server with VITE_USE_CLOUD=true: signs in to the production project. */
export const useCloudFlag = import.meta.env.VITE_USE_CLOUD === 'true';
