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

## Deploy to the existing Firebase project

1. Confirm `bballconnector` has a registered web app, a default Firestore database, a default Cloud Storage bucket and Blaze billing.
2. In **Firebase Authentication**, enable **Email/Password** and turn off end-user account creation under **Settings → User actions**. Confirm this setting before publishing. If the console prompts for Firebase Authentication with Identity Platform to expose this setting, complete the upgrade before enabling access. Only administrative account creation should be enabled.
3. Copy `.env.example` to `.env.production.local`. Fill the web SDK values from **Project settings → General → Your apps → SDK setup and configuration**. These values belong to the BBall Connector web app. The Firebase CLI can also show them with `firebase apps:sdkconfig WEB --project bballconnector`.
4. Verify the Firebase CLI is signed in as the Google account that manages the project. If prompted for reauthentication, run `firebase login --reauth`.
5. Ensure the Cloud Functions runtime service account can use Firestore and manage Authentication users and storage objects. If those roles are not already assigned, grant **Cloud Datastore User** and **Firebase Authentication Admin** on this project and **Storage Object User** on its image bucket.
6. Deploy with `npm run deploy`. This targets `bballconnector` and deploys Hosting, Firestore rules, Storage rules and the Sydney functions.
7. Under **Authentication → Users**, create the first administrator's email/password account. Grant its app role with the commands below. Use Google Cloud credentials with Firebase Authentication admin permission, then sign out and back in if already signed in.

```sh
gcloud auth application-default login
npm run admin:grant -- your-email@example.com
```

Open the Hosting URL printed by the deploy command. Under **Admin → Accounts**, enter a user's name and email to create their account and send a Firebase password setup link. Add them to a chat separately. A chat linked to a season gives its members access to that season's roster, schedule and game statistics. Ended seasons remain available for reference.

## Access and limits

Chat membership controls messages, images and linked team information. Only the message author can edit their message. Unread counts follow the account across sessions and decrement when messages appear in the visible thread. Browser uploads are converted to JPEG and limited to 2,000,000 bytes by the server. Chat images are served by a membership-checked function without public download links. Each chat supports up to 100 members and each roster up to 100 players.
