import { isSettlementCategory } from "./firebase-config.js";
import { parseLocalISODate, toLocalISODate } from "./date-utils.js";

const MONTH_MAP = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12
};

const WEEKDAY_MAP = {
  sunday: 0, sun: 0,
  monday: 1, mon: 1,
  tuesday: 2, tue: 2, tues: 2,
  wednesday: 3, wed: 3,
  thursday: 4, thu: 4, thurs: 4,
  friday: 5, fri: 5,
  saturday: 6, sat: 6
};

const CATEGORY_KEYWORDS = {
  "Credit Card Bills": [
    "credit card bill", "card bill", "cc bill", "card payment", "statement bill"
  ],
  "Food & Dining": [
    "lunch", "dinner", "breakfast", "brunch", "coffee", "tea", "chai", "snack", "snacks",
    "cafe", "restaurant", "dining", "pizza", "burger", "biryani", "swiggy", "zomato",
    "meal", "eat", "food", "tiffin"
  ],
  "Groceries": [
    "groceries", "grocery", "milk", "bread", "eggs", "veggies", "vegetables", "fruits",
    "supermarket", "mart", "kirana", "blinkit", "zepto", "instamart", "bigbasket", "dmart"
  ],
  "Transport": [
    "metro", "uber", "ola", "rapido", "auto", "rickshaw", "cab", "taxi", "bus", "fuel",
    "petrol", "diesel", "parking", "toll", "train", "irctc", "flight", "commute", "travel"
  ],
  "Bills & Utilities": [
    "electricity", "power", "water", "gas", "internet", "broadband", "wifi", "recharge",
    "mobile", "postpaid", "dth", "rent", "maintenance", "utility", "utilities", "bill"
  ],
  "Shopping": [
    "shopping", "shop", "amazon", "flipkart", "myntra", "clothes", "shirt", "shoes",
    "electronics", "mall", "order"
  ],
  "Entertainment": [
    "movie", "cinema", "pvr", "inox", "netflix", "prime", "hotstar", "spotify",
    "youtube", "game", "concert", "show", "entertainment"
  ],
  "Health": [
    "medicine", "medicines", "pharmacy", "apollo", "doctor", "clinic", "hospital",
    "health", "dental", "checkup", "lab", "gym", "fitness"
  ],
  "Education": [
    "book", "books", "course", "udemy", "coursera", "tuition", "school", "college",
    "exam", "fees", "stationery", "education"
  ]
};

function shiftDays(isoDate, deltaDays) {
  const d = parseLocalISODate(isoDate);
  d.setDate(d.getDate() + deltaDays);
  return toLocalISODate(d);
}

/**
 * Evaluates a simple +/- arithmetic expression (e.g. "120+45" or "500-50").
 * Returns null when invalid or <= 0.
 * @param {string} expr
 * @returns {number|null}
 */
export function evaluateAmountExpression(expr) {
  const cleaned = String(expr || "").replace(/[,₹$]/g, "").replace(/\s+/g, "");
  if (!/^\d+(?:\.\d+)?(?:[+-]\d+(?:\.\d+)?)*$/.test(cleaned)) {
    return null;
  }
  const tokens = cleaned.match(/[+-]?\d+(?:\.\d+)?/g);
  if (!tokens) return null;
  const total = tokens.reduce((sum, tok) => sum + parseFloat(tok), 0);
  if (!Number.isFinite(total) || total <= 0 || total > 100000000) return null;
  return Math.round(total * 100) / 100;
}

function extractDateFromText(text, todayISO) {
  let working = text;
  let date = null;

  // 1. YYYY-MM-DD
  const isoMatch = working.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (isoMatch) {
    date = isoMatch[1];
    working = working.replace(isoMatch[0], " ");
    return { date, text: working };
  }

  // 2. DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = working.match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      date = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      working = working.replace(dmyMatch[0], " ");
      return { date, text: working };
    }
  }

  // 3. Relative phrases
  if (/\bday before yesterday\b/i.test(working)) {
    date = shiftDays(todayISO, -2);
    working = working.replace(/\bday before yesterday\b/gi, " ");
    return { date, text: working };
  }
  if (/\byesterday\b/i.test(working)) {
    date = shiftDays(todayISO, -1);
    working = working.replace(/\byesterday\b/gi, " ");
    return { date, text: working };
  }
  if (/\btoday\b/i.test(working)) {
    date = todayISO;
    working = working.replace(/\btoday\b/gi, " ");
    return { date, text: working };
  }
  const daysAgoMatch = working.match(/\b(\d{1,2})\s+days?\s+ago\b/i);
  if (daysAgoMatch) {
    const n = Number(daysAgoMatch[1]);
    if (n >= 1 && n <= 60) {
      date = shiftDays(todayISO, -n);
      working = working.replace(daysAgoMatch[0], " ");
      return { date, text: working };
    }
  }

  // 4. "last monday" / "on tuesday"
  const weekdayMatch = working.match(
    /\b(?:last|on)\s+(sunday|sun|monday|mon|tuesday|tue|tues|wednesday|wed|thursday|thu|thurs|friday|fri|saturday|sat)\b/i
  );
  if (weekdayMatch) {
    const targetDow = WEEKDAY_MAP[weekdayMatch[1].toLowerCase()];
    const todayDate = parseLocalISODate(todayISO);
    let diff = todayDate.getDay() - targetDow;
    if (diff <= 0) diff += 7;
    date = shiftDays(todayISO, -diff);
    working = working.replace(weekdayMatch[0], " ");
    return { date, text: working };
  }

  // 5. "5 dec" / "5th december" / "dec 5"
  const yearNow = Number(todayISO.slice(0, 4));
  const dayMonthMatch = working.match(
    /\b(?:on\s+)?(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/i
  );
  if (dayMonthMatch) {
    const day = Number(dayMonthMatch[1]);
    const month = MONTH_MAP[dayMonthMatch[2].toLowerCase()];
    if (month && day >= 1 && day <= 31) {
      date = `${yearNow}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      working = working.replace(dayMonthMatch[0], " ");
      return { date, text: working };
    }
  }

  const monthDayMatch = working.match(
    /\b(?:on\s+)?(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?\b/i
  );
  if (monthDayMatch) {
    const month = MONTH_MAP[monthDayMatch[1].toLowerCase()];
    const day = Number(monthDayMatch[2]);
    if (month && day >= 1 && day <= 31) {
      date = `${yearNow}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      working = working.replace(monthDayMatch[0], " ");
      return { date, text: working };
    }
  }

  return { date: null, text: working };
}

function matchCategory(text, availableCategories) {
  const lower = text.toLowerCase();

  // Check Credit Card Bills first so "credit card bill" isn't confused with Bills & Utilities
  if (availableCategories.includes("Credit Card Bills")) {
    for (const kw of CATEGORY_KEYWORDS["Credit Card Bills"]) {
      if (lower.includes(kw)) return "Credit Card Bills";
    }
  }

  // Exact or word match against user's active/custom categories
  for (const cat of availableCategories) {
    const catLower = cat.toLowerCase();
    if (catLower === "other") continue;
    if (lower.includes(catLower)) {
      return cat;
    }
  }

  // Keyword dictionary lookup against active categories
  for (const [cat, keywords] of Object.entries(CATEGORY_KEYWORDS)) {
    if (!availableCategories.includes(cat)) continue;
    for (const kw of keywords) {
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (new RegExp(`\\b${escaped}\\b`, "i").test(lower)) {
        return cat;
      }
    }
  }

  return null;
}

/**
 * Parses natural-language expense input (typed or voice-transcribed) into structured fields.
 * Examples:
 * - "250 lunch cc" -> { amount: 250, category: "Food & Dining", paymentMethod: "credit_card", note: "Lunch" }
 * - "spent 120+45 on metro yesterday" -> { amount: 165, category: "Transport", date: <yesterday>, note: "Metro" }
 *
 * @param {string} rawText
 * @param {{ categories?: string[], todayISO: string, settlementCategories?: string[] }} options
 */
export function parseQuickExpenseInput(
  rawText,
  { categories = [], todayISO, settlementCategories = [] }
) {
  const input = String(rawText || "").trim();
  if (!input) {
    return {
      amount: null,
      category: null,
      paymentMethod: null,
      date: null,
      note: "",
      entryType: "expense"
    };
  }

  // 1. Extract date first so day numbers don't collide with amounts
  const dateResult = extractDateFromText(input, todayISO);
  let working = dateResult.text;

  // 2. Match category before stripping payment-method words (so "credit card bill" matches)
  const category = matchCategory(working, categories);

  // 3. Detect payment method
  let paymentMethod = null;
  const ccPattern =
    /\b(?:(?:via|with|by|on|using)\s+)?(?:credit\s*card|cc|card)(?!\s*bill)\b/i;
  const cashPattern =
    /\b(?:(?:via|with|by|on|using)\s+)?(?:cash|upi|gpay|phonepe|paytm|bank|netbanking|debit(?:\s*card)?)\b/i;

  if (ccPattern.test(working) && category !== "Credit Card Bills") {
    paymentMethod = "credit_card";
    working = working.replace(ccPattern, " ");
  } else if (cashPattern.test(working)) {
    paymentMethod = "cash_bank";
    working = working.replace(cashPattern, " ");
  }

  // 4. Extract amount or +/- expression
  let amount = null;
  const amtMatch = working.match(
    /(?:₹|\$|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d+)?(?:\s*[+-]\s*\d[\d,]*(?:\.\d+)?)*)\s*(?:rs\.?|inr|rupees?|bucks)?/i
  );
  if (amtMatch) {
    const parsed = evaluateAmountExpression(amtMatch[1]);
    if (parsed !== null) {
      amount = parsed;
      working = working.replace(amtMatch[0], " ");
    }
  }

  // 5. Clean remaining text into a crisp note
  working = working
    .replace(/\b(?:spent|paid|pay|bought|buy|took|take|added|add|log)\b/gi, " ")
    .replace(/\b(?:rs\.?|inr|rupees?|bucks)\b/gi, " ")
    .replace(/[₹$]/g, " ")
    .replace(/\b(?:for|on|at|to|via|with|using|by|from|in)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  const note = working
    ? (working.charAt(0).toUpperCase() + working.slice(1)).slice(0, 120)
    : "";

  const entryType =
    category && isSettlementCategory(category, settlementCategories) ? "transfer" : "expense";

  return {
    amount,
    category,
    paymentMethod,
    date: dateResult.date,
    note,
    entryType
  };
}
