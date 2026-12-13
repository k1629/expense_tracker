import { AI_CONFIG, firebaseConfig, isFirebaseConfigured, isSettlementCategory } from "./firebase-config.js";

const FIREBASE_SDK_BASE = "https://www.gstatic.com/firebasejs/12.0.0";

let sdkPromise = null;
let aiSdkPromise = null;
let appInstance = null;
let authInstance = null;
let dbInstance = null;
let aiInstance = null;
let appCheckPromise = null;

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

function ensureAppCheck(app) {
  if (!AI_CONFIG.appCheckSiteKey) return Promise.resolve();
  if (!appCheckPromise) {
    appCheckPromise = import(`${FIREBASE_SDK_BASE}/firebase-app-check.js`)
      .then(({ initializeAppCheck, ReCaptchaEnterpriseProvider, ReCaptchaV3Provider }) => {
        const ProviderClass =
          AI_CONFIG.appCheckProvider === "enterprise"
            ? ReCaptchaEnterpriseProvider
            : ReCaptchaV3Provider;
        initializeAppCheck(app, {
          provider: new ProviderClass(AI_CONFIG.appCheckSiteKey),
          isTokenAutoRefreshEnabled: true
        });
      })
      .catch(() => {});
  }
  return appCheckPromise;
}

/**
 * Ensures Firebase App, Auth, and Firestore are initialized when config is present.
 * Starts App Check without blocking auth-state restoration on startup.
 */
export async function ensureFirebase() {
  if (!isFirebaseConfigured()) {
    throw new Error("Firebase is not configured yet. Update js/firebase-config.js first.");
  }
  const { appMod, authMod, firestoreMod } = await loadFirebaseSdks();
  if (!appInstance) {
    appInstance = appMod.initializeApp(firebaseConfig);
    authInstance = authMod.getAuth(appInstance);
    try {
      dbInstance = firestoreMod.initializeFirestore(appInstance, {
        localCache: firestoreMod.persistentLocalCache({
          tabManager: firestoreMod.persistentMultipleTabManager()
        })
      });
    } catch {
      dbInstance = firestoreMod.getFirestore(appInstance);
    }
  }
  if (AI_CONFIG.appCheckSiteKey) {
    ensureAppCheck(appInstance);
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

export async function signInWithGoogle() {
  const { auth, authMod } = await ensureFirebase();
  const provider = new authMod.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  try {
    const credential = await authMod.signInWithPopup(auth, provider);
    return credential.user;
  } catch (err) {
    const code = err && typeof err === "object" && "code" in err ? String(err.code) : "";
    if (
      code === "auth/popup-blocked" ||
      code === "auth/operation-not-supported-in-this-environment"
    ) {
      await authMod.signInWithRedirect(auth, provider);
      return null;
    }
    throw err;
  }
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

export async function saveUserProfile(
  uid,
  {
    displayName,
    currency,
    customCategories,
    hiddenDefaultCategories = [],
    settlementCategories = [],
    monthlyBudget = 0,
    categoryBudgets = {},
    cardStatementDay = 0,
    recurringTemplates = []
  }
) {
  const { auth, db, authMod, firestoreMod } = await ensureFirebase();
  const cleanName = (displayName || "").trim().slice(0, 80);
  const sanitizeList = (arr, maxLen) =>
    Array.isArray(arr)
      ? arr
          .map((c) => String(c).trim())
          .filter((c) => c.length >= 1 && c.length <= maxLen)
          .slice(0, 20)
      : [];

  const sanitizedCategoryBudgets = {};
  if (categoryBudgets && typeof categoryBudgets === "object") {
    for (const [cat, limit] of Object.entries(categoryBudgets)) {
      const cleanCat = String(cat).trim().slice(0, 40);
      const num = Math.round((Number(limit) || 0) * 100) / 100;
      if (cleanCat && num > 0 && num <= 100000000 && Object.keys(sanitizedCategoryBudgets).length < 30) {
        sanitizedCategoryBudgets[cleanCat] = num;
      }
    }
  }

  const sanitizedTemplates = Array.isArray(recurringTemplates)
    ? recurringTemplates
        .filter((t) => t && t.category && Number(t.amount) > 0)
        .slice(0, 20)
        .map((t) => ({
          id: String(t.id || Math.random().toString(36).slice(2, 10)).slice(0, 24),
          category: String(t.category).trim().slice(0, 40),
          amount: Math.round(Number(t.amount) * 100) / 100,
          paymentMethod: t.paymentMethod === "credit_card" ? "credit_card" : "cash_bank",
          entryType: t.entryType === "transfer" ? "transfer" : "expense",
          note: String(t.note || "").trim().slice(0, 120),
          dayOfMonth: Math.min(31, Math.max(1, Math.floor(Number(t.dayOfMonth) || 1)))
        }))
    : [];

  const cleanMonthlyBudget = Math.min(100000000, Math.max(0, Math.round((Number(monthlyBudget) || 0) * 100) / 100));
  const cleanStatementDay = Math.min(31, Math.max(0, Math.floor(Number(cardStatementDay) || 0)));

  const payload = {
    currency: currency || "INR",
    customCategories: sanitizeList(customCategories, 32),
    hiddenDefaultCategories: sanitizeList(hiddenDefaultCategories, 40),
    settlementCategories: sanitizeList(settlementCategories, 40),
    monthlyBudget: cleanMonthlyBudget,
    categoryBudgets: sanitizedCategoryBudgets,
    cardStatementDay: cleanStatementDay,
    recurringTemplates: sanitizedTemplates,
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

export async function subscribeExpenses(uid, onData, onError, { sinceDate = "" } = {}) {
  const { db, firestoreMod } = await ensureFirebase();
  const expensesRef = firestoreMod.collection(db, "users", uid, "expenses");
  const constraints = [];
  if (sinceDate && /^\d{4}-\d{2}-\d{2}$/.test(sinceDate)) {
    constraints.push(firestoreMod.where("date", ">=", sinceDate));
  }
  constraints.push(firestoreMod.orderBy("date", "desc"));
  const q = firestoreMod.query(expensesRef, ...constraints);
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

export async function importExpensesBatch(uid, items) {
  const { db, firestoreMod } = await ensureFirebase();
  const expensesRef = firestoreMod.collection(db, "users", uid, "expenses");
  const CHUNK_SIZE = 400;
  let imported = 0;

  for (let i = 0; i < items.length; i += CHUNK_SIZE) {
    const chunk = items.slice(i, i + CHUNK_SIZE);
    const batch = firestoreMod.writeBatch(db);
    const nowTs = firestoreMod.serverTimestamp();
    for (const item of chunk) {
      const docRef = firestoreMod.doc(expensesRef);
      batch.set(docRef, {
        date: item.date,
        amount: Math.round(Number(item.amount) * 100) / 100,
        category: String(item.category || "").trim().slice(0, 40),
        note: String(item.note || "").trim().slice(0, 120),
        entryType: item.entryType === "transfer" ? "transfer" : "expense",
        paymentMethod: item.paymentMethod === "credit_card" ? "credit_card" : "cash_bank",
        createdAt: nowTs,
        updatedAt: nowTs
      });
      imported += 1;
    }
    await batch.commit();
  }
  return imported;
}

async function loadFirebaseAiSdk() {
  if (!aiSdkPromise) {
    aiSdkPromise = import(`${FIREBASE_SDK_BASE}/firebase-ai.js`);
  }
  return aiSdkPromise;
}

/**
 * Pre-warms Firebase AI Logic SDK, App Check token, and AI client in the background
 * so voice/text AI requests incur minimal cold-start latency.
 */
export async function prewarmFirebaseAI() {
  if (!isFirebaseConfigured()) return;
  try {
    const [{ app }, aiMod] = await Promise.all([ensureFirebase(), loadFirebaseAiSdk()]);
    if (!aiInstance) {
      aiInstance = aiMod.getAI(app, { backend: new aiMod.GoogleAIBackend() });
    }
  } catch {
    // non-fatal prewarm
  }
}

/**
 * Normalizes and validates structured JSON returned by Firebase AI Logic.
 * @param {unknown} raw
 * @param {{ categories?: string[], todayISO: string, settlementCategories?: string[] }} options
 */
export function normalizeAiExpenseResult(
  raw,
  { categories = [], todayISO, settlementCategories = [] }
) {
  const obj = raw && typeof raw === "object" ? raw : {};
  const numAmount = Number(obj.amount);
  const amount =
    Number.isFinite(numAmount) && numAmount > 0 && numAmount <= 100000000
      ? Math.round(numAmount * 100) / 100
      : null;

  const rawCat = String(obj.category || "").trim();
  const matchedCat =
    categories.find((c) => c.toLowerCase() === rawCat.toLowerCase()) ||
    (categories.includes("Other") ? "Other" : categories[0] || null);

  const paymentMethod = obj.paymentMethod === "credit_card" ? "credit_card" : "cash_bank";
  const rawDate = String(obj.date || "").trim();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : todayISO;
  const note = String(obj.note || "").trim().slice(0, 120);
  const transcript = String(obj.transcript || "").trim().slice(0, 240);

  const isTransfer =
    Boolean(obj.isSettlement) ||
    (matchedCat ? isSettlementCategory(matchedCat, settlementCategories) : false);

  return {
    transcript,
    amount,
    category: matchedCat,
    paymentMethod,
    date,
    note,
    entryType: isTransfer ? "transfer" : "expense"
  };
}

/**
 * Uses Firebase AI Logic (Gemini Developer API) to transcribe audio or parse text into
 * structured expense fields.
 * @param {{ audioBase64?: string, audioMimeType?: string, text?: string, categories: string[], todayISO: string, settlementCategories?: string[], currency?: string }} params
 */
export async function extractExpenseWithFirebaseAI({
  audioBase64 = "",
  audioMimeType = "audio/webm",
  text = "",
  categories = [],
  todayISO,
  settlementCategories = [],
  currency = "INR"
}) {
  const { app } = await ensureFirebase();
  await ensureAppCheck(app);
  const aiMod = await loadFirebaseAiSdk();

  if (!aiInstance) {
    aiInstance = aiMod.getAI(app, { backend: new aiMod.GoogleAIBackend() });
  }

  const { Schema } = aiMod;
  const categoryList = categories.length ? categories : ["Other"];
  const responseSchema = Schema.object({
    properties: {
      transcript: Schema.string(),
      amount: Schema.number({ nullable: true }),
      category: Schema.enumString({ enum: categoryList }),
      paymentMethod: Schema.enumString({ enum: ["cash_bank", "credit_card"] }),
      date: Schema.string(),
      note: Schema.string(),
      isSettlement: Schema.boolean()
    }
  });

  const model = aiMod.getGenerativeModel(aiInstance, {
    model: AI_CONFIG.model || "gemini-2.5-flash-lite",
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema,
      temperature: 0.1
    }
  });

  const prompt = [
    `You are an expense-entry parser. Extract one expense from the ${audioBase64 ? "audio" : "text"}.`,
    `Context: Today=${todayISO}, Currency=${currency}.`,
    `Allowed categories (pick exact match): ${categoryList.join(", ")}.`,
    `Settlement categories (set isSettlement=true): ${settlementCategories.length ? settlementCategories.join(", ") : "Credit Card Bills"}.`,
    "Rules:",
    "- transcript: exact words spoken/typed (or empty string if inaudible).",
    "- amount: numeric value only (convert spoken numbers like 'two hundred fifty' -> 250, '1.5k' -> 1500). Return null if no amount was stated; never invent an amount.",
    "- date: YYYY-MM-DD. Resolve 'today', 'yesterday', 'day before yesterday', or weekday/month names relative to Today. Default to Today if no date mentioned.",
    "- paymentMethod: 'credit_card' if speaker mentions credit card / card / cc (unless paying a credit card bill itself), otherwise 'cash_bank' (cash, UPI, GPay, PhonePe, Paytm, debit, bank).",
    "- category: choose the closest matching allowed category; use 'Credit Card Bills' when paying a card bill.",
    "- note: concise 1-5 word description of the item/merchant (exclude amount, date, and payment method)."
  ].join("\n");

  const parts = [prompt];
  if (audioBase64) {
    parts.push({
      inlineData: {
        data: audioBase64,
        mimeType: audioMimeType
      }
    });
  } else if (text) {
    parts.push(`User input: ${text}`);
  }

  const result = await model.generateContent(parts);
  const rawText = String(result.response.text() || "").trim();
  const cleanJson = rawText.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  const parsedRaw = JSON.parse(cleanJson || "{}");
  const parsed = Array.isArray(parsedRaw) ? parsedRaw[0] : parsedRaw;

  return normalizeAiExpenseResult(parsed, {
    categories: categoryList,
    todayISO,
    settlementCategories
  });
}
