// Start the Firestore emulator with --rules firestore.rules --project_id demo-meetspan --port 18392.
import assert from "node:assert/strict";
import { initializeApp, deleteApp } from "firebase/app";
import {
  collection, connectFirestoreEmulator, doc, getDoc, getDocs, getFirestore, query,
  setDoc, setLogLevel, updateDoc, where, writeBatch,
} from "firebase/firestore";

setLogLevel("silent");
const apps = [];
function client(uid) {
  const app = initializeApp({ projectId: "demo-meetspan" }, uid);
  apps.push(app);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, "127.0.0.1", 18392, { mockUserToken: { sub: uid } });
  return db;
}
const owner = client("creator");
const guest = client("guest");
const base = "polls/test" + Date.now();
const poll = doc(owner, base);
const reply = doc(guest, base + "/participants/answer");
const email = doc(guest, base + "/emails/guest");
const deny = (op) => assert.rejects(op, { code: "permission-denied" });
try {
  await setDoc(poll, { organizerUid: "creator", adminTokenHash: "digest", status: "open" });
  assert.ok((await getDoc(doc(guest, base))).exists());
  await deny(getDocs(collection(guest, "polls")));
  await deny(getDocs(query(collection(guest, "polls"), where("organizerUid", "==", "creator"))));
  assert.ok(!(await getDocs(query(collection(owner, "polls"), where("organizerUid", "==", "creator")))).empty);
  await deny(updateDoc(doc(guest, base), { title: "Changed" }));
  await deny(updateDoc(poll, { organizerUid: "guest" }));
  await deny(updateDoc(poll, { adminTokenHash: "changed" }));
  await deny(setDoc(doc(guest, "polls/missing/participants/r"), { ownerUid: "guest" }));
  await deny(setDoc(doc(guest, "polls/missing/emails/guest"), { email: "a@example.invalid" }));
  const submit = writeBatch(guest);
  submit.set(reply, { ownerUid: "guest" });
  submit.delete(email); // also valid on a first reply without a private address
  await submit.commit();
  await deny(updateDoc(doc(owner, reply.path), { selectedSlots: [] }));
  await setDoc(email, { email: "a@example.invalid" });
  await deny(getDoc(email));
  assert.ok((await getDoc(doc(owner, email.path))).exists());
  await updateDoc(poll, { status: "closed" });
  await deny(updateDoc(reply, { selectedSlots: [] }));
  await deny(setDoc(doc(guest, base + "/participants/new"), { ownerUid: "guest" }));
  await deny(updateDoc(email, { email: "b@example.invalid" }));
  const closed = writeBatch(guest);
  closed.update(reply, { selectedSlots: [1] });
  closed.delete(email);
  await deny(closed.commit());
  assert.ok((await getDoc(doc(owner, email.path))).exists());
  await updateDoc(poll, { status: "open" });
  await updateDoc(reply, { selectedSlots: [] });
  console.log("Firestore emulator: owner, guest, privacy, close and reopen passed.");
} finally {
  await Promise.all(apps.map(deleteApp));
}
