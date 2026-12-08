/**
 * Firebase Web App configuration.
 * Replace the placeholder strings below with your own Firebase project's config
 * from Firebase Console -> Project Settings -> Your apps -> Web app.
 */
export const firebaseConfig = {
  apiKey: "AIzaSyDkf8_rk9ADomoB2aTwput1VHrFy-Hguuw",
  authDomain: "expense-tracker-48f2f.firebaseapp.com",
  projectId: "expense-tracker-48f2f",
  storageBucket: "expense-tracker-48f2f.firebasestorage.app",
  messagingSenderId: "587012553309",
  appId: "1:587012553309:web:a32ae3b462a9323459abb4",
  measurementId: "G-PYF7YLH1RJ"
};

export const AI_CONFIG = {
  model: "gemini-3.5-flash-lite",
  appCheckSiteKey: "6Ldi_0EuAAAAADKmWGN356Ev9EyZifdFfN7Azetl",
  appCheckProvider: "enterprise"
};

export const DEFAULT_CATEGORIES = [
  "Food & Dining",
  "Groceries",
  "Transport",
  "Bills & Utilities",
  "Shopping",
  "Entertainment",
  "Health",
  "Education",
  "Credit Card Bills",
  "Other"
];

export const SETTLEMENT_CATEGORIES = new Set(["Credit Card Bills"]);

/**
 * Returns true if the category represents a bill settlement / internal transfer
 * rather than a new consumption expense.
 * @param {string} category
 * @param {string[]} [customSettlementCategories]
 * @returns {boolean}
 */
export function isSettlementCategory(category, customSettlementCategories = []) {
  const clean = String(category || "").trim();
  if (!clean) return false;
  if (SETTLEMENT_CATEGORIES.has(clean)) return true;
  if (Array.isArray(customSettlementCategories)) {
    const lower = clean.toLowerCase();
    return customSettlementCategories.some((c) => String(c || "").trim().toLowerCase() === lower);
  }
  return false;
}

export const CURRENCY_META = {
  INR: { symbol: "₹", locale: "en-IN" },
  USD: { symbol: "$", locale: "en-US" },
  EUR: { symbol: "€", locale: "de-DE" },
  GBP: { symbol: "£", locale: "en-GB" },
  JPY: { symbol: "¥", locale: "ja-JP" },
  CAD: { symbol: "$", locale: "en-CA" },
  AUD: { symbol: "$", locale: "en-AU" }
};

export const CATEGORY_PALETTE = [
  "#2563eb",
  "#16a34a",
  "#f59e0b",
  "#ef4444",
  "#8b5cf6",
  "#06b6d4",
  "#ec4899",
  "#14b8a6",
  "#f97316",
  "#6366f1",
  "#84cc16",
  "#64748b"
];

/**
 * Checks whether firebaseConfig has been populated with real project credentials.
 * @returns {boolean}
 */
export function isFirebaseConfigured() {
  const { apiKey, authDomain, projectId, appId } = firebaseConfig;
  const required = [apiKey, authDomain, projectId, appId];
  return required.every(
    (val) => typeof val === "string" && val.trim().length > 0 && !val.includes("YOUR_")
  );
}

/**
 * Returns a deterministic color from CATEGORY_PALETTE for any category name.
 * @param {string} category
 * @param {string[]} [orderedCategories]
 * @returns {string}
 */
export function getCategoryColor(category, orderedCategories = DEFAULT_CATEGORIES) {
  const idx = orderedCategories.indexOf(category);
  if (idx >= 0) {
    return CATEGORY_PALETTE[idx % CATEGORY_PALETTE.length];
  }
  let hash = 0;
  for (let i = 0; i < category.length; i += 1) {
    hash = (hash * 31 + category.charCodeAt(i)) >>> 0;
  }
  return CATEGORY_PALETTE[hash % CATEGORY_PALETTE.length];
}
