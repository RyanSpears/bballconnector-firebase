# BBall Connector

An invite-only Vue and Firebase app for basketball team chats, rosters, schedules and game statistics.

## Run locally

Requires Node.js 22, the Firebase CLI and a Java runtime supported by the Firestore emulator. On macOS with Homebrew OpenJDK, add its bin directory to PATH if Java is missing.

### Terminal 1 — Firebase emulators

Open Terminal or Ghostty on your Mac. From the project folder, install dependencies on first setup and start the emulators.

```sh
cd /Users/ryanspears/Documents/Development/Projects/bballconnector
npm ci
npm --prefix functions ci
npm run emulators
```

Wait until Firebase reports that all emulators are ready. Leave this terminal running.

### Terminal 2 — Web app

Open a second terminal tab. Seed the demo accounts, then start Vite.

```sh
cd /Users/ryanspears/Documents/Development/Projects/bballconnector
npm run seed
npm run dev -- --host 127.0.0.1
```

If the current emulator session already has the demo accounts, skip `npm run seed`. Keep both terminals open and use the exact **Local** URL Vite prints, usually [http://127.0.0.1:5173](http://127.0.0.1:5173).

### Local sign-in

| Role | Email | Password |
| --- | --- | --- |
| Administrator | `admin@example.test` | `LocalOnly123!` |
| Team member | `member@example.test` | `LocalOnly123!` |
| Guest | `guest@example.test` | `LocalOnly123!` |

These accounts belong to the local Auth emulator. Sign in as the administrator first. Open **Admin → Players** to create a player, **Teams** to create a season and assign its roster, and **Chats** to give accounts access. Use separate browser profiles to test multiple accounts at once. The Auth emulator prints password setup and reset links in the emulator terminal.

### Troubleshooting

- **`ERR_CONNECTION_REFUSED`** means the browser could not connect to a server at that address. The Firebase emulators provide backend services. Vite serves the web page. Check that Vite is still running in Terminal 2 and open the exact **Local** URL it printed, including its port. If Vite fails with `listen EPERM` in the Codex workspace, run it from Terminal or Ghostty on your Mac.
- **The page opens but sign-in fails.** Check that the emulators are ready, run `npm run seed` in the project folder, then retry with the demo credentials above.

### Tests and build

These commands finish and exit. Start Vite separately to keep the web app running.

```sh
npm test
npm run build
npm run test:emulators
```

Stop the running emulators before running `npm run test:emulators`. The integration suite starts its own demo Firebase services and shuts them down when it finishes.

## Deploy to Firebase Hosting

Run the deployment from Terminal or Ghostty on your Mac, in the BBall Connector project folder. Use the Google account that manages the `bballconnector` Firebase project.

### First deployment

1. Confirm `bballconnector` has a registered web app, a default Firestore database, a default Cloud Storage bucket and Blaze billing.
2. In **Firebase Authentication**, enable **Email/Password** and turn off end-user account creation under **Settings → User actions**. Confirm this setting before publishing. If the console prompts for Firebase Authentication with Identity Platform to expose this setting, complete the upgrade before enabling access. Only administrative account creation should be enabled.
3. If `.env.production.local` doesn't exist, create it with `cp -n .env.example .env.production.local`. Fill in the web SDK values from **Project settings → General → Your apps → BBall Connector Web → SDK setup and configuration**. Match the six `VITE_FIREBASE_*` entries to `apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId` and `appId` from your web app's configuration.
4. If `firebase --version` reports that the command is missing, install the CLI with `npm install -g firebase-tools`. Run `firebase login`, then `firebase projects:list` and check that `bballconnector` appears. If an existing login needs to be refreshed, run `firebase login --reauth`.
5. Ensure the Cloud Functions runtime service account can use Firestore and manage Authentication users and storage objects. If those roles are not already assigned, grant **Cloud Datastore User** and **Firebase Authentication Admin** on this project and **Storage Object User** on its image bucket.
6. Install dependencies and deploy from the project folder.

```sh
cd /Users/ryanspears/Documents/Development/Projects/bballconnector
npm ci
npm --prefix functions ci
npm run deploy
```

The deploy script checks the production web configuration, builds the Vue app into `dist/` and deploys Hosting, Firestore rules and indexes, Storage rules and the Sydney Cloud Functions to `bballconnector`. The repository already contains `firebase.json` with the Hosting directory and Vue route rewrite.

Open the **Hosting URL** printed at the end of deployment, typically [https://bballconnector.web.app](https://bballconnector.web.app). Check that the sign-in screen loads.

### Set up the first administrator

In [production Firebase Authentication → Users](https://console.firebase.google.com/project/bballconnector/authentication/users), create the first administrator's email/password account if it doesn't already exist. Use the exact email from that account in the grant command. If you need to set a new password for an existing account, use **Forgot password?** on the [production sign-in page](https://bballconnector.web.app).

If your Mac reports `gcloud: command not found`, install the Google Cloud CLI with Homebrew:

```sh
brew install --cask gcloud-cli
```

From the BBall Connector project folder, run the following commands. Complete the browser sign-in with a Google account that has Firebase Authentication admin permission on `bballconnector` before running the grant. This creates Application Default Credentials for the script. Run this step even if you've already signed in with the Firebase CLI.

```sh
gcloud auth application-default login
gcloud auth application-default set-quota-project bballconnector
npm run admin:grant -- your-email@example.com
```

Sign in on the live site and check that **Admin** appears. If you were already signed in, sign out and back in to refresh your role. Under **Admin → Accounts**, enter a user's name and email to create their account and send a Firebase password setup link. Add them to a chat separately. A chat linked to a season gives its members access to that season's roster, schedule and game statistics. Ended seasons remain available for reference.

### Troubleshoot production sign-in and permissions

- **Check your email and password.** Verify the exact email in Firebase Authentication and use the password for BBall Connector. Use **Forgot password?** to reset it.
- **Could not load the default credentials.** Run `gcloud auth application-default login`, finish the browser sign-in, and rerun the admin grant.
- **Identity Toolkit requires a quota project.** Run `gcloud auth application-default set-quota-project bballconnector` and retry. The grant script also defaults its quota project to `bballconnector`.
- **Missing or insufficient permissions after sign-in.** If you deployed only Hosting, publish the app's Firestore rules with the command below and refresh. If Firebase CLI authentication has expired, run `firebase login --reauth` first.

```sh
firebase deploy --only firestore:rules --project bballconnector
```

### Publish a frontend-only update

For changes limited to the web UI, such as CSS, run:

```sh
npm run deploy:hosting
```

Both deploy commands read `.env.production.local` before building. The file uses one `VITE_FIREBASE_...` assignment per line, as shown in `.env.example`. If Hosting displays **Setup required**, check that these assignments are present and rerun `npm run deploy:hosting`. If the update also changes Cloud Functions, Firestore rules or indexes, or Storage rules, use `npm run deploy`.

See the [Firebase Hosting quickstart](https://firebase.google.com/docs/hosting/quickstart) for the CLI workflow.

## Access and limits

Chat membership controls messages, images and linked team information. Only the message author can edit their message. Unread counts follow the account across sessions and decrement when messages appear in the visible thread. Browser uploads are converted to JPEG and limited to 2,000,000 bytes by the server. Chat images are served by a membership-checked function without public download links. Each chat supports up to 100 members and each roster up to 100 players.
