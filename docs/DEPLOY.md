# Deploying Statline (Firebase)

Statline runs on Firebase's free Spark plan: Hosting, Authentication (Google) and Firestore.
Until `src/firebaseConfig.ts` has an `apiKey`, the app runs in **local mode**: no sign-in, data
stays in the browser.

## One-time setup (Firebase console)

1. **Create a project** at https://console.firebase.google.com. Analytics is optional.
2. **Authentication** → Get started → Sign-in method → enable **Google**.
3. **Firestore Database** → Create database → production mode → pick a region (it can't be changed later).
4. **Project settings → General → Your apps** → add a **Web app**. Copy its `firebaseConfig`
   into `src/firebaseConfig.ts`. These values aren't secrets; `firestore.rules` controls access.
5. Set the project for the CLI: put the project ID in `.firebaserc`.
6. CLI (installed as a dev dependency): sign in once with
   ```powershell
   npx firebase login
   ```

## Deploy

```powershell
npm run deploy
```

This builds the app and deploys Hosting plus the Firestore rules. The app is then live at
`https://<project-id>.web.app`.

## Custom domain: fitness.thehartcloud.com

1. **Hosting → Add custom domain** → `fitness.thehartcloud.com`. Add the DNS records Firebase
   shows (a TXT record to verify, then the A record(s) it lists) at your DNS provider. The SSL
   certificate is issued automatically, usually within an hour (it can take up to 24h).
2. **Authentication → Settings → Authorized domains**: make sure `fitness.thehartcloud.com` is
   listed (add it if not).
3. **Google Cloud console → APIs & Services → Credentials** → OAuth 2.0 client
   "Web client (auto created by Google Service)" → **Authorized redirect URIs**, add:
   - `https://fitness.thehartcloud.com/__/auth/handler`

   On the custom domain the app uses its own domain for sign-in (see `src/data/firebase.ts`),
   so redirect sign-in keeps working in home-screen mode and in browsers that block
   third-party storage (Safari).
4. **Google Auth Platform → Branding** (OAuth consent screen): set the app name to "Statline"
   and add a support email. With only the basic scopes (name, email), anyone with a Google
   account can sign in without app verification.

## How data is stored

- `users/{uid}`: profile, exercise library, plans, active plan.
- `users/{uid}/sessions/{sessionId}`: one document per logged session.
- Each user can only read and write their own tree (`firestore.rules`).
- Firestore's offline cache (IndexedDB) means logging works without signal and syncs later.
- New accounts start fresh with the sample plan. Data from local mode is not migrated.
