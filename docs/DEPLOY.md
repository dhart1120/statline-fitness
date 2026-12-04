# Deploying Statline (Firebase)

Statline runs on Firebase's free Spark plan: Hosting, Authentication (Google) and Firestore.
Until `src/firebaseConfig.ts` has an `apiKey`, the app runs in **local mode**: no sign-in, data
stays in the browser.

## Local development

`npm run dev` always runs in local mode, even with an `apiKey`: no sign-in, no Firestore, data in
the browser's localStorage for `localhost:5173`. Real account data is never read or written.

- **Starting over:** Settings → Data → Reset all data clears the dev copy. There's no import yet,
  so dev data starts from the sample plan.
- **Working on sign-in or sync:** add `VITE_USE_CLOUD=true` to `.env.development.local` and
  restart the dev server. This signs in to the **production** project, so anything you do there
  changes real data.
- Production builds (`npm run build`, deploys, `npm run preview`) always use the cloud when an
  `apiKey` is set; `VITE_USE_CLOUD` has no effect on them.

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

Every push to `main` deploys automatically once the tests and build pass
(`.github/workflows/ci.yml`, job `deploy`). To redeploy without a new commit: GitHub →
**Actions** → **CI** → **Run workflow** on `main`. Pull requests only run the checks.

Deploys go out as Hosting plus the Firestore rules. The app is live at
`https://<project-id>.web.app`.

From your machine (same targets, skips CI):

```powershell
npm run deploy
```

## Deploy from GitHub: one-time setup

GitHub signs in to Google Cloud as a service account whose JSON key is stored as a secret.

1. **Create the service account.** Google Cloud console → project `statline-fitness` →
   **IAM & Admin → Service Accounts** → **Create service account**. Name it
   `github-deploy-service-account` (the one in use today:
   `github-deploy-service-account@statline-fitness.iam.gserviceaccount.com`).
   Grant these roles:
   - Firebase Hosting Admin
   - Firebase Rules Admin
   - API Keys Viewer
   - Service Usage Consumer

   If a deploy fails with a permission error, the log names the missing permission; add the
   role that has it. (Firebase Admin covers everything, but it also gives full access to all
   Firestore data.)
2. **Create a key.** Open the service account → **Keys → Add key → Create new key → JSON**.
   A `.json` file downloads.
3. **Create the GitHub environment.** Repo → **Settings → Environments → New environment**,
   name it `production`. Under **Deployment branches and tags**, choose **Selected branches
   and tags** and add `main`. Only workflow runs on `main` can then read its secrets.
4. **Add the secret.** In the `production` environment → **Add environment secret**:
   name `FIREBASE_SERVICE_ACCOUNT`, value the entire contents of the JSON file.
5. **Delete the downloaded JSON file** from your machine. Don't commit it.
6. Push to `main` (or use **Run workflow**) and watch the **Actions** tab.

**If the key leaks**, delete it on the **Keys** tab of `github-deploy-service-account`
(deploys stop at once), then create a new one and replace the secret.

**Checking a deploy.** Firebase console → **Hosting → Release history** and **Firestore →
Rules** show each release with its time and who made it. In the Google Cloud console,
**Logging → Logs Explorer** with this query shows the rules releases (and anything else the key
writes):

```
protoPayload.authenticationInfo.principalEmail="github-deploy-service-account@statline-fitness.iam.gserviceaccount.com"
```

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
