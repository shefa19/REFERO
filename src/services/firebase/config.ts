import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import { getAuth, Auth } from 'firebase/auth';
import { initializeFirestore, getFirestore, Firestore } from 'firebase/firestore';
import { getStorage, FirebaseStorage } from 'firebase/storage';
import { getDatabase, Database } from 'firebase/database';

export interface FirebaseEnvConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  databaseURL?: string;
}

const resolvedProjectId = import.meta.env.VITE_FIREBASE_PROJECT_ID || '';
const resolvedDatabaseUrl =
  import.meta.env.VITE_FIREBASE_DATABASE_URL ||
  (resolvedProjectId ? `https://${resolvedProjectId}-default-rtdb.firebaseio.com` : '');

const firebaseConfig: FirebaseEnvConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || '',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '',
  projectId: resolvedProjectId,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || '',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '',
  ...(resolvedDatabaseUrl ? { databaseURL: resolvedDatabaseUrl } : {}),
};

export const isFirebaseConfigured = (): boolean => {
  return Boolean(
    firebaseConfig.apiKey &&
    firebaseConfig.projectId &&
    firebaseConfig.apiKey !== 'YOUR_API_KEY' &&
    !firebaseConfig.apiKey.includes('PLACEHOLDER')
  );
};

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Firestore | null = null;
let storage: FirebaseStorage | null = null;
let rtdb: Database | null = null;

if (isFirebaseConfigured()) {
  try {
    app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
    auth = getAuth(app);
    try {
      db = initializeFirestore(app, {
        experimentalForceLongPolling: true,
      });
    } catch {
      db = getFirestore(app);
    }
    storage = getStorage(app);
    if (resolvedDatabaseUrl) {
      try {
        rtdb = getDatabase(app, resolvedDatabaseUrl);
      } catch (rtdbError) {
        console.warn('Firebase RTDB initialization note:', rtdbError);
        rtdb = null;
      }
    }
  } catch (error) {
    console.warn('Firebase initialization warning:', error);
  }
}

export const isRealtimeDbConfigured = (): boolean => Boolean(rtdb);

export { app, auth, db, storage, rtdb, firebaseConfig };
