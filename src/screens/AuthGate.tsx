import type { User } from 'firebase/auth';
import { type ReactNode, useEffect, useState } from 'react';
import { APP_NAME } from '../appName';
import { type SyncState, startSync } from '../data/cloud';
import { signIn, watchAuth } from '../data/firebase';
import { drafts } from '../data/store';

/** Cloud mode: nothing renders until the user is signed in and their data has loaded. */
export function AuthGate({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [sync, setSync] = useState<SyncState>({ status: 'loading' });

  useEffect(
    () =>
      watchAuth((u) => {
        // An in-progress workout belongs to whoever started it.
        if (!u) drafts.clear();
        setUser(u);
      }),
    [],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: restart sync only when the signed-in account changes, not on every new user object
  useEffect(() => {
    if (!user) return;
    setSync({ status: 'loading' });
    return startSync(user, setSync);
  }, [user?.uid]);

  if (user === undefined || (user && sync.status === 'loading')) return <Splash />;
  if (!user) return <SignIn />;
  if (sync.status === 'error') {
    return (
      <Splash>
        <p className="note">Couldn’t load your data: {sync.message}</p>
        <button className="btn ghost" onClick={() => location.reload()}>
          Try again
        </button>
      </Splash>
    );
  }
  return <>{children}</>;
}

function Splash({ children }: { children?: ReactNode }) {
  return (
    <div className="auth">
      <img src="/favicon.svg" alt="" width={88} height={88} />
      <h1 className="app-title">{APP_NAME}</h1>
      {children}
    </div>
  );
}

function SignIn() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setError(null);
    setBusy(true);
    try {
      await signIn();
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        setError((e as Error).message);
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <Splash>
      <p className="auth-tag">Strength and stamina, ranked. Show up in the window, beat last time, level up.</p>
      <button className="btn block google" onClick={go} disabled={busy}>
        <GoogleG />
        Continue with Google
      </button>
      {error && (
        <p className="note" style={{ color: 'var(--bad)' }}>
          {error}
        </p>
      )}
    </Splash>
  );
}

function GoogleG() {
  return (
    <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
      <path
        fill="#FFC107"
        d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"
      />
      <path
        fill="#FF3D00"
        d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
      />
      <path
        fill="#4CAF50"
        d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"
      />
      <path
        fill="#1976D2"
        d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"
      />
    </svg>
  );
}
