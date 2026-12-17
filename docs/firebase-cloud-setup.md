# Firebase cloud accounts

Tenno Hub uses email/password or Google sign-in and Cloud Firestore. The public web configuration for the `tenno-hub` project is included in `src/cloud/cloudConfig.ts`. Guest use and Progress Pack import/export remain available. Signing in to a new cloud profile offers to copy the existing guest progress or start fresh. The guest copy stays on the device.

## Console setup

1. Create a dedicated Firebase project, or use a project dedicated to this app. Register a Web app in Project settings → Your apps. Copy the Web SDK configuration.
2. In Authentication → Sign-in method, enable Email/Password and Google, and set the Google support email. In Authentication → Settings → Authorized domains, add `appl3tree.github.io` and `localhost` for local testing. Add any custom hosting domain too.
3. Create a Cloud Firestore database in production mode. Choose the region carefully. This repository's rules apply to the entire default database, so do not deploy them to a shared project without reconciling its existing rules.
4. Deploy the included rules and index configuration using the Firebase CLI from the repository root.

   ```sh
   npx firebase-tools login
   npx firebase-tools deploy --project YOUR_PROJECT_ID --only firestore:rules,firestore:indexes
   ```

   The rules restrict access to the authenticated owner's documents. The index exemption prevents indexing the large progress payloads. Never leave Firestore in test mode.
5. Optionally override the included project configuration in `.env.local` for local development. Use the corresponding values from the Web SDK config.

   ```dotenv
   VITE_FIREBASE_API_KEY=
   VITE_FIREBASE_AUTH_DOMAIN=
   VITE_FIREBASE_PROJECT_ID=
   VITE_FIREBASE_APP_ID=
   ```

6. For a different deployment project, set the same four names in GitHub → Settings → Secrets and variables → Actions → Variables. The Pages workflow embeds them at build time. Firebase web configuration is public. Never put service-account keys or other private credentials in Vite variables.

## Verify

Run `npm run dev`, sign in, choose whether to copy guest progress, and wait for **Synced** in the account panel. Open the app in a second browser, sign in with the same Google account, and verify the data. Check that a different account cannot see it. Test concurrent edits from two devices and verify the conflict chooser appears. Deploy to Pages after the variables and rules are configured.

Cloud writes are debounced and revision-checked. Progress is split into documents to stay below Firestore's document size limit, with a 6 MiB total limit. Pending changes are cached on the device under the signed-in account. Cloud loading and transactions require a connection. If a save fails, use Retry sync and keep the device cache until it succeeds. Firestore usage may incur charges, so review quotas and billing alerts.

Google sign-in uses a popup. Allow popups for the site if the browser blocks it. Users can link a second sign-in method from the Cloud account panel while signed in, keeping the same progress. Email users can request a password reset link from the sign-in panel. Firebase Authentication and Firestore security rules must be configured before live sign-in can work.
