import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import { connectFirestoreEmulator, initializeFirestore } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';

export const local = import.meta.env.DEV && import.meta.env.VITE_USE_EMULATORS !== 'false';
const env = import.meta.env;
const config = local ? {
  apiKey: 'demo-key', projectId: 'demo-bballconnector',
  authDomain: 'demo-bballconnector.firebaseapp.com'
} : {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID
};
export const configured = Boolean(config.apiKey && config.projectId && (local || config.appId));
const app = configured ? initializeApp(config) : null;
export const auth = app && getAuth(app);
// Use long polling for the local emulator to avoid buffered streaming responses.
export const db = app && initializeFirestore(app, local ? { experimentalForceLongPolling: true } : {});
const functions = app && getFunctions(app, 'australia-southeast1');
if (local) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099');
  connectFirestoreEmulator(db, '127.0.0.1', 8085);
  connectFunctionsEmulator(functions, '127.0.0.1', 5001);
}
export async function call(name, data = {}, options) {
  return (await httpsCallable(functions, name, options)(data)).data;
}
