// ⚠️  REPLACE THESE VALUES with your Firebase project config
// Get them from: Firebase Console → Project Settings → Your Apps → SDK setup

import { initializeApp } from 'firebase/app'
import { getDatabase } from 'firebase/database'

const firebaseConfig = {
  apiKey: "AIzaSyC4mz6XUcnkw9b6sChCWQFhvvqwuqW6uBY",
  authDomain: "thunderbird-golf.firebaseapp.com",
  projectId: "thunderbird-golf",
  storageBucket: "thunderbird-golf.firebasestorage.app",
  messagingSenderId: "567326062363",
  appId: "1:567326062363:web:51332256136d336e0945be",
  measurementId: "G-CTNES7DNXN"
}

const app = initializeApp(firebaseConfig)
export const db = getDatabase(app)
