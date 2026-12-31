import { getFirestore } from "firebase/firestore";
import { isFirebaseConfigured } from "../firebase";

// Separate the database SDK from authentication. The default app is initialized
// by firebase.ts, and getFirestore reuses its instance across all readers.
export function db() {
  if (!isFirebaseConfigured) throw new Error("Firebase is not configured.");
  return getFirestore();
}

export { doc, getDoc, setDoc } from "firebase/firestore";
