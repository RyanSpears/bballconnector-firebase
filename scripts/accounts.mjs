import { createRequire } from 'node:module';

const require = createRequire(new URL('../functions/package.json', import.meta.url));
const { applicationDefault, initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');

const [operation, email] = process.argv.slice(2);
const local = !operation;
if (operation && (operation !== '--grant-admin' || !email)) {
  throw new Error('Usage: npm run admin:grant -- your-email@example.com');
}

const projectId = local ? 'demo-bballconnector' : 'bballconnector';
if (local) {
  process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';
} else if (process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  throw new Error('Unset FIREBASE_AUTH_EMULATOR_HOST before granting a production role.');
} else {
  process.env.GOOGLE_CLOUD_QUOTA_PROJECT ??= projectId;
}
const auth = getAuth(initializeApp(local ? { projectId } : { projectId, credential: applicationDefault() }));

async function seed(email, name, admin) {
  let user;
  try {
    user = await auth.createUser({ email, displayName: name, password: 'LocalOnly123!' });
  } catch (error) {
    if (error.code !== 'auth/email-already-exists') throw error;
    user = await auth.getUserByEmail(email);
  }
  if (admin) await auth.setCustomUserClaims(user.uid, { ...user.customClaims, admin: true });
}
if (local) {
  await seed('admin@example.test', 'Demo Admin', true);
  await seed('member@example.test', 'Demo Member', false);
  await seed('guest@example.test', 'Demo Guest', false);
  console.log('Local accounts: admin@example.test, member@example.test, guest@example.test. Password: LocalOnly123!');
} else {
  const user = await auth.getUserByEmail(email);
  await auth.setCustomUserClaims(user.uid, { ...user.customClaims, admin: true });
  const updated = await auth.getUser(user.uid);
  if (updated.customClaims?.admin !== true) throw new Error('Firebase did not confirm the admin claim.');
  console.log('System administrator access verified for ' + updated.email + ' on ' + projectId +
    '. Sign out and back in to refresh the role.');
}
