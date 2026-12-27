/**
 * firebase/client.js — Single Firebase initialization (RTDB + Anonymous Auth) for a5x-lab
 */
import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, signInAnonymously } from 'firebase/auth';
import { getDatabase } from 'firebase/database';

const firebaseConfig = {
  apiKey: 'AIzaSyBiiKAMc6B1l3pGQCy-Ag-A_lTZtFFOnHc',
  authDomain: 'a5x-lab.firebaseapp.com',
  databaseURL: 'https://a5x-lab-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'a5x-lab',
  storageBucket: 'a5x-lab.firebasestorage.app',
  messagingSenderId: '458659293983',
  appId: '1:458659293983:web:fe8dc423a924a5eab6de2a',
};

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getDatabase(app);

let authPromise = null;

/** Ensure anonymous sign-in completes before any RTDB read/write */
export async function ensureAnonAuth() {
  if (auth.currentUser) return auth.currentUser.uid;
  if (!authPromise) {
    authPromise = signInAnonymously(auth).then((cred) => cred.user.uid);
  }
  return authPromise;
}
