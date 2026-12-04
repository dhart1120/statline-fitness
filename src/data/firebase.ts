import { type FirebaseApp, initializeApp } from 'firebase/app';
import {
  type Auth,
  signOut as fbSignOut,
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  type User,
} from 'firebase/auth';
import {
  type Firestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
import { firebaseConfig } from '../firebaseConfig';
import { isCloudEnabled, useCloudFlag } from '../flags';

export const cloudEnabled = isCloudEnabled({
  apiKey: firebaseConfig.apiKey,
  prod: import.meta.env.PROD,
  useCloudFlag,
});

let app: FirebaseApp | undefined;
let auth: Auth | undefined;
let db: Firestore | undefined;

function init() {
  if (app || !cloudEnabled) return;
  // On a custom domain, serve the sign-in handler from the same origin (Firebase Hosting provides
  // /__/auth/handler). That keeps redirect sign-in working in browsers that block third-party
  // storage, but the domain's handler URL must be an authorized redirect URI (docs/DEPLOY.md).
  // Localhost and the default *.web.app / *.firebaseapp.com domains use the project's default.
  const defaultHost = /^(localhost|127\.0\.0\.1|\[::1\])$|\.web\.app$|\.firebaseapp\.com$/.test(location.hostname);
  app = initializeApp({ ...firebaseConfig, authDomain: defaultHost ? firebaseConfig.authDomain : location.host });
  auth = getAuth(app);
  db = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    ignoreUndefinedProperties: true,
  });
}

export function firestore(): Firestore {
  init();
  return db!;
}

export function watchAuth(cb: (user: User | null) => void): () => void {
  init();
  return onAuthStateChanged(auth!, cb);
}

/** Home-screen apps can't reliably use popups, so they redirect instead. */
export async function signIn() {
  init();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const standalone =
    matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone;
  if (standalone) await signInWithRedirect(auth!, provider);
  else await signInWithPopup(auth!, provider);
}

export async function signOut() {
  init();
  await fbSignOut(auth!);
}

export function currentUser(): User | null {
  init();
  return auth?.currentUser ?? null;
}
