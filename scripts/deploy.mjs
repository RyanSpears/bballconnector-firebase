import { spawnSync } from 'node:child_process';
import { loadEnv } from 'vite';

const project = 'bballconnector';
const env = loadEnv('production', process.cwd());
const required = ['API_KEY', 'PROJECT_ID', 'AUTH_DOMAIN', 'APP_ID', 'STORAGE_BUCKET', 'MESSAGING_SENDER_ID'];
const missing = required.filter((key) => !env['VITE_FIREBASE_' + key]);
if (missing.length || env.VITE_FIREBASE_PROJECT_ID !== project) {
  console.error('Set the registered BBall Connector web app values in .env.production.local before deploying.');
  if (missing.length) console.error('Missing: ' + missing.join(', '));
  process.exit(1);
}

const result = spawnSync('firebase', ['deploy', '--project', project, '--only', 'hosting,firestore,storage,functions'], { stdio: 'inherit' });
if (result.error) throw result.error;
process.exit(result.status ?? 1);
