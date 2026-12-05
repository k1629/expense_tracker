import { firebaseConfig, isFirebaseConfigured } from "./firebase-config.js";

const FIREBASE_SDK_BASE = "https://www.gstatic.com/firebasejs/11.6.0";

let sdkPromise = null;
let appInstance = null;
let authInstance = null;
let dbInstance = null;

async function loadFirebaseSdks() {
  if (!sdkPromise) {
    sdkPromise = Promise.all([
      import(`${FIREBASE_SDK_BASE}/firebase-app.js`),
      import(`${FIREBASE_SDK_BASE}/firebase-auth.js`),
      import(`${FIREBASE_SDK_BASE}/firebase-firestore.js`)
    ]).then(([appMod, authMod, firestoreMod]) => ({
      appMod,
      authMod,
      firestoreMod
    }));
  }
  return sdkPromise;
}

/**
 * Ensures Firebase App, Auth, and Firestore are initialized when config is present.
 */
export async function ensureFirebase() {
  if (!isFirebaseConfigured()) {
    throw new Error("Firebase is not configured yet. Update js/firebase-config.js first.");
  }
  const { appMod, authMod, firestoreMod } = await loadFirebaseSdks();
  if (!appInstance) {
    appInstance = appMod.initializeApp(firebaseConfig);
    authInstance = authMod.getAuth(appInstance);
    dbInstance = firestoreMod.getFirestore(appInstance);
  }
  return {
    app: appInstance,
    auth: authInstance,
    db: dbInstance,
    authMod,
    firestoreMod
  };
}

/**
 * Maps Firebase Auth error codes to concise user-friendly messages.
 * @param {unknown} error
 * @returns {string}
 */
export function formatFirebaseError(error) {
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
  switch (code) {
    case "auth/invalid-email":
      return "Please enter a valid email address.";
    case "auth/user-disabled":
      return "This account has been disabled.";
    case "auth/user-not-found":
    case "auth/wrong-password":
    case "auth/invalid-credential":
      return "Incorrect email or password.";
    case "auth/email-already-in-use":
      return "An account with this email already exists. Try signing in instead.";
    case "auth/weak-password":
      return "Password must be at least 6 characters long.";
    case "auth/too-many-requests":
      return "Too many attempts. Please wait a moment and try again.";
    case "auth/network-request-failed":
      return "Network error. Check your internet connection and try again.";
    case "permission-denied":
      return "Permission denied by Firestore rules. Verify firestore.rules is published.";
    default:
      return (error && error.message) || "Something went wrong. Please try again.";
  }
}

export async function subscribeAuthState(callback) {
  const { auth, authMod } = await ensureFirebase();
  return authMod.onAuthStateChanged(auth, callback);
}

export async function signUpWithEmail({ email, password, displayName, currency }) {
  const { auth, db, authMod, firestoreMod } = await ensureFirebase();
  const credential = await authMod.createUserWithEmailAndPassword(auth, email, password);
  const cleanName = (displayName || "").trim();
  if (cleanName) {
    await authMod.updateProfile(credential.user, { displayName: cleanName });
  }
  const profilePayload = {
    currency: currency || "INR",
    customCategories: [],
    updatedAt: firestoreMod.serverTimestamp()
  };
  if (cleanName) {
    profilePayload.displayName = cleanName.slice(0, 80);
  }
  await firestoreMod.setDoc(firestoreMod.doc(db, "users", credential.user.uid), profilePayload);
  return credential.user;
}

export async function signInWithEmail({ email, password }) {
  const { auth, authMod } = await ensureFirebase();
  const credential = await authMod.signInWithEmailAndPassword(auth, email, password);
  return credential.user;
}

export async function sendPasswordReset(email) {
  const { auth, authMod } = await ensureFirebase();
  await authMod.sendPasswordResetEmail(auth, email);
}

export async function signOutUser() {
  const { auth, authMod } = await ensureFirebase();
  await authMod.signOut(auth);
}

export async function subscribeUserProfile(uid, onData, onError) {
  const { db, firestoreMod } = await ensureFirebase();
  const userRef = firestoreMod.doc(db, "users", uid);
  return firestoreMod.onSnapshot(
    userRef,
    (snap) => {
      if (snap.exists()) {
        onData(snap.data());
      } else {
        onData(null);
      }
    },
    onError
  );
}

export async function saveUserProfile(uid, { displayName, currency, customCategories }) {
  const { auth, db, authMod, firestoreMod } = await ensureFirebase();
  const cleanName = (displayName || "").trim().slice(0, 80);
  const sanitizedCategories = Array.isArray(customCategories)
    ? customCategories
        .map((c) => String(c).trim())
        .filter((c) => c.length >= 1 && c.length <= 32)
        .slice(0, 20)
    : [];

  const payload = {
    currency: currency || "INR",
    customCategories: sanitizedCategories,
    updatedAt: firestoreMod.serverTimestamp()
  };
  if (cleanName) {
    payload.displayName = cleanName;
  }

  await firestoreMod.setDoc(firestoreMod.doc(db, "users", uid), payload);
  if (auth.currentUser && cleanName && auth.currentUser.displayName !== cleanName) {
    await authMod.updateProfile(auth.currentUser, { displayName: cleanName });
  }
}

export async function subscribeExpenses(uid, onData, onError) {
  const { db, firestoreMod } = await ensureFirebase();
  const expensesRef = firestoreMod.collection(db, "users", uid, "expenses");
  const q = firestoreMod.query(expensesRef, firestoreMod.orderBy("date", "desc"));
  return firestoreMod.onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((docSnap) => {
        const data = docSnap.data();
        const createdAtMs =
          data.createdAt && typeof data.createdAt.toMillis === "function"
            ? data.createdAt.toMillis()
            : 0;
        return {
          id: docSnap.id,
          date: data.date,
          amount: Number(data.amount) || 0,
          category: data.category,
          note: data.note || "",
          entryType: data.entryType === "transfer" ? "transfer" : "expense",
          paymentMethod: data.paymentMethod === "credit_card" ? "credit_card" : "cash_bank",
          createdAtMs
        };
      });
      onData(items);
    },
    onError
  );
}

export async function addExpense(
  uid,
  { date, amount, category, note, entryType = "expense", paymentMethod = "cash_bank" }
) {
  const { db, firestoreMod } = await ensureFirebase();
  const expensesRef = firestoreMod.collection(db, "users", uid, "expenses");
  const nowTs = firestoreMod.serverTimestamp();
  await firestoreMod.addDoc(expensesRef, {
    date,
    amount: Math.round(Number(amount) * 100) / 100,
    category: category.trim().slice(0, 40),
    note: (note || "").trim().slice(0, 120),
    entryType: entryType === "transfer" ? "transfer" : "expense",
    paymentMethod: paymentMethod === "credit_card" ? "credit_card" : "cash_bank",
    createdAt: nowTs,
    updatedAt: nowTs
  });
}

export async function updateExpense(
  uid,
  expenseId,
  { date, amount, category, note, entryType = "expense", paymentMethod = "cash_bank" }
) {
  const { db, firestoreMod } = await ensureFirebase();
  const docRef = firestoreMod.doc(db, "users", uid, "expenses", expenseId);
  await firestoreMod.updateDoc(docRef, {
    date,
    amount: Math.round(Number(amount) * 100) / 100,
    category: category.trim().slice(0, 40),
    note: (note || "").trim().slice(0, 120),
    entryType: entryType === "transfer" ? "transfer" : "expense",
    paymentMethod: paymentMethod === "credit_card" ? "credit_card" : "cash_bank",
    updatedAt: firestoreMod.serverTimestamp()
  });
}

export async function deleteExpense(uid, expenseId) {
  const { db, firestoreMod } = await ensureFirebase();
  const docRef = firestoreMod.doc(db, "users", uid, "expenses", expenseId);
  await firestoreMod.deleteDoc(docRef);
}
