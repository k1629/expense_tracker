import {
  DEFAULT_CATEGORIES,
  getCategoryColor,
  isFirebaseConfigured,
  isSettlementCategory
} from "../js/firebase-config.js";
import {
  enumerateDays,
  enumerateMonths,
  formatCurrency,
  getBillingCycleRange,
  getLastNMonthsRange,
  getMonthRange,
  getTodayLocalISO,
  getWeekRange,
  toLocalISODate
} from "../js/date-utils.js";
import {
  aggregateByCategory,
  buildCategoryTrendSeries,
  computeBudgetProgress,
  computeCardCycleSummary,
  computeSummaryStats,
  escapeCsvCell,
  expensesToCsv,
  filterExpenses,
  isExcludedFromSpendTotals,
  parseCsvExpenses
} from "../js/analytics.js";
import {
  evaluateAmountExpression,
  parseQuickExpenseInput
} from "../js/quick-parse.js";
import { normalizeAiExpenseResult } from "../js/firebase-client.js";

const results = [];

function assert(condition, message) {
  if (!condition) {
    throw new Error(message || "Assertion failed");
  }
}

function assertEqual(actual, expected, message) {
  if (actual !== expected) {
    throw new Error(`${message || "Mismatch"}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function test(name, fn) {
  try {
    fn();
    results.push({ name, passed: true });
  } catch (err) {
    results.push({ name, passed: false, error: err.message });
  }
}

test("toLocalISODate formats local calendar date without UTC shift", () => {
  const localLateNight = new Date(2026, 11, 3, 23, 45, 0);
  assertEqual(toLocalISODate(localLateNight), "2026-12-03", "Local date should remain Dec 03");
  assert(/^\d{4}-\d{2}-\d{2}$/.test(getTodayLocalISO()), "Today ISO matches YYYY-MM-DD");
});

test("getWeekRange computes Monday-to-Sunday range", () => {
  const { start, end } = getWeekRange("2026-12-03"); // Thursday
  assertEqual(start, "2026-11-30", "Monday start");
  assertEqual(end, "2026-12-06", "Sunday end");
});

test("getMonthRange and getLastNMonthsRange compute accurate bounds", () => {
  const month = getMonthRange("2026-02-14");
  assertEqual(month.start, "2026-02-01", "Feb start");
  assertEqual(month.end, "2026-02-28", "Feb non-leap end");
  assertEqual(month.monthPrefix, "2026-02", "Month prefix");

  const sixMonths = getLastNMonthsRange("2026-12-03", 6);
  assertEqual(sixMonths.start, "2026-07-01", "6 months start");
  assertEqual(sixMonths.end, "2026-12-31", "6 months end");
});

test("enumerateDays and enumerateMonths cover full inclusive intervals", () => {
  assertEqual(enumerateDays("2026-11-29", "2026-12-02").length, 4, "4 days across month boundary");
  const months = enumerateMonths("2026-10-15", "2027-01-05");
  assertEqual(months.join(","), "2026-10,2026-11,2026-12,2027-01", "Months across year boundary");
});

test("filterExpenses filters by date range and category and sorts newest first", () => {
  const sample = [
    { id: "1", date: "2026-12-01", amount: 120, category: "Food & Dining", createdAtMs: 10 },
    { id: "2", date: "2026-12-03", amount: 250, category: "Transport", createdAtMs: 20 },
    { id: "3", date: "2026-12-03", amount: 500, category: "Food & Dining", createdAtMs: 30 },
    { id: "4", date: "2026-11-25", amount: 900, category: "Shopping", createdAtMs: 40 }
  ];

  const decOnly = filterExpenses(sample, { startDate: "2026-12-01", endDate: "2026-12-31" });
  assertEqual(decOnly.length, 3, "3 December expenses");
  assertEqual(decOnly[0].id, "3", "Newest expense on Dec 03 first");

  const foodDec = filterExpenses(sample, {
    startDate: "2026-12-01",
    endDate: "2026-12-31",
    category: "Food & Dining"
  });
  assertEqual(foodDec.length, 2, "2 Food expenses in December");
});

test("aggregateByCategory calculates totals, counts, and percentages", () => {
  const sample = [
    { date: "2026-12-03", amount: 300, category: "Food & Dining" },
    { date: "2026-12-03", amount: 100, category: "Transport" },
    { date: "2026-12-02", amount: 100, category: "Food & Dining" }
  ];
  const agg = aggregateByCategory(sample, DEFAULT_CATEGORIES);
  assertEqual(agg.length, 2, "2 categories");
  assertEqual(agg[0].category, "Food & Dining", "Highest spend first");
  assertEqual(agg[0].total, 400, "Food total");
  assertEqual(agg[0].count, 2, "Food count");
  assertEqual(Math.round(agg[0].percentage), 80, "Food percentage");
  assertEqual(agg[1].total, 100, "Transport total");
});

test("computeSummaryStats calculates selected, today, month, and top category", () => {
  const all = [
    { date: "2026-12-03", amount: 200, category: "Food & Dining" },
    { date: "2026-12-03", amount: 50, category: "Transport" },
    { date: "2026-12-01", amount: 1000, category: "Bills & Utilities" },
    { date: "2026-11-28", amount: 400, category: "Shopping" }
  ];
  const todayOnly = filterExpenses(all, { startDate: "2026-12-03", endDate: "2026-12-03" });
  const stats = computeSummaryStats(all, todayOnly, "2026-12-03", DEFAULT_CATEGORIES);

  assertEqual(stats.selectedTotal, 250, "Selected today total");
  assertEqual(stats.todayTotal, 250, "Today total");
  assertEqual(stats.monthTotal, 1250, "December total");
  assertEqual(stats.topCategory.category, "Food & Dining", "Top category in selected view");
});

test("buildCategoryTrendSeries builds aligned daily and monthly series per category", () => {
  const all = [
    { date: "2026-11-10", amount: 150, category: "Food & Dining" },
    { date: "2026-12-01", amount: 200, category: "Food & Dining" },
    { date: "2026-12-03", amount: 90, category: "Transport" }
  ];

  const daily = buildCategoryTrendSeries(all, "daily", "2026-12-01", "2026-12-03", DEFAULT_CATEGORIES);
  assertEqual(daily.buckets.length, 3, "3 daily buckets");
  assertEqual(daily.datasets.length, 2, "2 active categories");
  const foodDaily = daily.datasets.find((d) => d.label === "Food & Dining");
  assertEqual(foodDaily.data.join(","), "200,0,0", "Food daily values aligned");

  const monthly = buildCategoryTrendSeries(all, "monthly", "2026-11-01", "2026-12-31", DEFAULT_CATEGORIES);
  assertEqual(monthly.buckets.length, 2, "2 monthly buckets");
  const foodMonthly = monthly.datasets.find((d) => d.label === "Food & Dining");
  assertEqual(foodMonthly.data.join(","), "150,200", "Food monthly totals aligned");
});

test("escapeCsvCell neutralizes spreadsheet formula injection", () => {
  assertEqual(escapeCsvCell("=CMD()"), "'=CMD()", "Prefix = neutralized");
  assertEqual(escapeCsvCell("+123"), "'+123", "Prefix + neutralized");
  assertEqual(escapeCsvCell('Coffee, "Hot"'), '"Coffee, ""Hot"""', "Quotes and commas escaped");
  const csv = expensesToCsv([{ date: "2026-12-03", category: "Food", amount: 50, note: "Tea" }], "INR");
  assert(csv.includes("Amount (INR)") && csv.includes("50.00"), "CSV includes header and row");
});

test("formatCurrency and getCategoryColor return expected values", () => {
  const formatted = formatCurrency(1250.5, "INR");
  assert(formatted.includes("₹") && formatted.includes("1,250.50"), `Expected INR format, got ${formatted}`);
  assert(getCategoryColor("Custom Travel", DEFAULT_CATEGORIES).startsWith("#"), "Deterministic hex color");
  assertEqual(isFirebaseConfigured(), true, "Firebase config is populated");
});

test("Credit Card Bills settlements are excluded from spend totals to prevent double-entry", () => {
  assert(DEFAULT_CATEGORIES.includes("Credit Card Bills"), "Credit Card Bills is a default category");
  assertEqual(isSettlementCategory("Credit Card Bills"), true, "Credit Card Bills is a settlement category");
  assertEqual(isSettlementCategory("Groceries"), false, "Groceries is a normal expense category");

  const entries = [
    { date: "2026-12-03", amount: 1200, category: "Groceries", paymentMethod: "credit_card", entryType: "expense" },
    { date: "2026-12-03", amount: 300, category: "Food & Dining", paymentMethod: "cash_bank", entryType: "expense" },
    { date: "2026-12-03", amount: 1500, category: "Credit Card Bills", paymentMethod: "cash_bank", entryType: "transfer" },
    { date: "2026-12-01", amount: 900, category: "Credit Card Bills" } // legacy/no entryType fallback
  ];

  assertEqual(isExcludedFromSpendTotals(entries[0]), false, "Card purchase counts as expense");
  assertEqual(isExcludedFromSpendTotals(entries[2]), true, "Transfer entry excluded");
  assertEqual(isExcludedFromSpendTotals(entries[3]), true, "Credit Card Bills category excluded even without entryType");

  const filtered = filterExpenses(entries, { startDate: "2026-12-01", endDate: "2026-12-31" });
  assertEqual(filtered.length, 4, "History still shows all 4 transactions");

  const stats = computeSummaryStats(entries, filtered, "2026-12-03", DEFAULT_CATEGORIES);
  assertEqual(stats.selectedTotal, 1500, "Selected total excludes Credit Card Bills (no double counting)");
  assertEqual(stats.selectedCount, 2, "Selected expense count excludes settlements");
  assertEqual(stats.settlementTotal, 2400, "Settlement total tracked separately");
  assertEqual(stats.settlementCount, 2, "Settlement count tracked separately");
  assertEqual(stats.monthTotal, 1500, "Month total excludes Credit Card Bills");
  assertEqual(stats.monthCreditCardTotal, 1200, "Month credit card spend tracked");

  const aggDefault = aggregateByCategory(filtered, DEFAULT_CATEGORIES);
  assertEqual(aggDefault.length, 2, "Category breakdown excludes Credit Card Bills by default");

  const aggIncluded = aggregateByCategory(
    filtered.filter((e) => e.category === "Credit Card Bills"),
    DEFAULT_CATEGORIES,
    { includeTransfers: true }
  );
  assertEqual(aggIncluded.length, 1, "Explicitly filtering Credit Card Bills includes it when requested");
  assertEqual(aggIncluded[0].total, 2400, "Included settlement total");

  const trend = buildCategoryTrendSeries(entries, "daily", "2026-12-01", "2026-12-03", DEFAULT_CATEGORIES);
  assertEqual(trend.datasets.some((d) => d.label === "Credit Card Bills"), false, "Trend excludes Credit Card Bills by default");

  const csv = expensesToCsv(filtered, "INR");
  assert(csv.includes("Bill Settlement (Excluded)") && csv.includes("Credit Card"), "CSV labels settlements and payment methods");
});

test("filterExpenses supports paymentMethod, searchQuery, and amount sorting", () => {
  const sample = [
    { id: "1", date: "2026-12-01", amount: 120, category: "Food & Dining", paymentMethod: "credit_card", note: "Coffee" },
    { id: "2", date: "2026-12-02", amount: 450, category: "Transport", paymentMethod: "cash_bank", note: "Metro pass" },
    { id: "3", date: "2026-12-03", amount: 250, category: "Groceries", paymentMethod: "credit_card", note: "Fresh veggies" }
  ];

  const cardOnly = filterExpenses(sample, { paymentMethod: "credit_card" });
  assertEqual(cardOnly.length, 2, "2 credit card entries");

  const searchRes = filterExpenses(sample, { searchQuery: "metro" });
  assertEqual(searchRes.length, 1, "Search matches note");
  assertEqual(searchRes[0].id, "2", "Matched Metro pass");

  const byAmountAsc = filterExpenses(sample, { sortBy: "amount", sortDir: "asc" });
  assertEqual(byAmountAsc.map((x) => x.id).join(","), "1,3,2", "Sorted by amount ascending");
});

test("getBillingCycleRange, computeBudgetProgress, and computeCardCycleSummary work accurately", () => {
  const c1 = getBillingCycleRange("2026-12-20", 15);
  assertEqual(c1.start, "2026-12-16", "Cycle starts day after previous close");
  assertEqual(c1.end, "2027-01-15", "Cycle ends on next month close");

  const c2 = getBillingCycleRange("2026-12-10", 15);
  assertEqual(c2.start, "2026-11-16", "Cycle before close starts in Nov");
  assertEqual(c2.end, "2026-12-15", "Cycle before close ends Dec 15");

  const expenses = [
    { date: "2026-12-02", amount: 850, category: "Groceries", paymentMethod: "credit_card", entryType: "expense" },
    { date: "2026-12-04", amount: 200, category: "Transport", paymentMethod: "cash_bank", entryType: "expense" },
    { date: "2026-12-05", amount: 850, category: "HDFC Card Bill", paymentMethod: "cash_bank", entryType: "transfer" }
  ];

  assertEqual(isSettlementCategory("HDFC Card Bill", ["HDFC Card Bill"]), true, "Custom settlement category detected");

  const budgets = computeBudgetProgress(
    expenses,
    "2026-12-05",
    1000,
    { Groceries: 1000, Transport: 150 },
    ["HDFC Card Bill"]
  );
  assertEqual(budgets.overall.spent, 1050, "Overall spent excludes transfer");
  assertEqual(budgets.overall.status, "over", "Overall budget is over 100%");
  const groc = budgets.categories.find((c) => c.category === "Groceries");
  assertEqual(groc.status, "warn", "Groceries at 85% is warn");

  const cycle = computeCardCycleSummary(expenses, "2026-12-05", 15, ["HDFC Card Bill"]);
  assertEqual(cycle.cycleCardSpend, 850, "Card spend in cycle");
  assertEqual(cycle.cycleBillsPaid, 850, "Bills paid in cycle");
});

test("parseCsvExpenses parses exported rows and reports invalid rows", () => {
  const csv = [
    "Date,Category,Type,Payment Method,Amount (INR),Note",
    '2026-12-01,Groceries,Expense,Credit Card,450.50,"Milk, Bread"',
    "2026-12-02,Credit Card Bills,Bill Settlement (Excluded),Cash / Bank,450.50,'=Pay",
    "bad-date,Shopping,Expense,Cash / Bank,100,Oops"
  ].join("\n");

  const { rows, errors } = parseCsvExpenses(csv);
  assertEqual(rows.length, 2, "2 valid rows parsed");
  assertEqual(errors.length, 1, "1 invalid row reported");
  assertEqual(rows[0].paymentMethod, "credit_card", "Credit Card parsed");
  assertEqual(rows[0].note, "Milk, Bread", "Quoted comma preserved");
  assertEqual(rows[1].entryType, "transfer", "Settlement parsed as transfer");
  assertEqual(rows[1].note, "=Pay", "Formula-injection prefix stripped");
});

test("evaluateAmountExpression evaluates inline +/- math safely", () => {
  assertEqual(evaluateAmountExpression("120+45"), 165, "Simple addition");
  assertEqual(evaluateAmountExpression("500 - 50 + 25.50"), 475.5, "Mixed +/- with decimals");
  assertEqual(evaluateAmountExpression("abc"), null, "Rejects non-numeric text");
});

test("parseQuickExpenseInput parses natural language, dates, math, and payment methods", () => {
  const opts = {
    categories: DEFAULT_CATEGORIES,
    todayISO: "2026-12-07",
    settlementCategories: ["Credit Card Bills"]
  };

  const p1 = parseQuickExpenseInput("spent 250 on lunch with credit card yesterday", opts);
  assertEqual(p1.amount, 250, "NLP amount");
  assertEqual(p1.category, "Food & Dining", "NLP category");
  assertEqual(p1.paymentMethod, "credit_card", "NLP credit card");
  assertEqual(p1.date, "2026-12-06", "NLP yesterday date");
  assertEqual(p1.note, "Lunch", "NLP cleaned note");

  const p2 = parseQuickExpenseInput("120+45 metro via upi on 5 dec", opts);
  assertEqual(p2.amount, 165, "Inline math evaluated");
  assertEqual(p2.category, "Transport", "Metro -> Transport");
  assertEqual(p2.paymentMethod, "cash_bank", "UPI -> cash_bank");

  const pSpoken = parseQuickExpenseInput("two hundred fifty on coffee with credit card", opts);
  assertEqual(pSpoken.amount, 250, "Spoken number words converted to digits");
  assertEqual(pSpoken.category, "Food & Dining", "Coffee -> Food & Dining");
  assertEqual(pSpoken.paymentMethod, "credit_card", "Spoken credit card");

  const pK = parseQuickExpenseInput("1.5k groceries yesterday", opts);
  assertEqual(pK.amount, 1500, "1.5k shorthand converted to 1500");
  assertEqual(p2.date, "2026-12-05", "5 dec parsed cleanly without colliding with amount");

  const p3 = parseQuickExpenseInput("paid 5000 credit card bill", opts);
  assertEqual(p3.amount, 5000, "Bill amount");
  assertEqual(p3.category, "Credit Card Bills", "Credit Card Bills matched");
  assertEqual(p3.entryType, "transfer", "Settlement auto-detected as transfer");
});

test("normalizeAiExpenseResult validates and normalizes Firebase AI structured output", () => {
  const res = normalizeAiExpenseResult(
    {
      transcript: "Paid 420 for groceries on credit card",
      amount: 420,
      category: "groceries",
      paymentMethod: "credit_card",
      date: "bad-date",
      note: "Weekly groceries",
      isSettlement: false
    },
    {
      categories: DEFAULT_CATEGORIES,
      todayISO: "2026-12-07",
      settlementCategories: ["Credit Card Bills"]
    }
  );
  assertEqual(res.amount, 420, "Valid numeric amount");
  assertEqual(res.category, "Groceries", "Case-insensitive category match");
  assertEqual(res.paymentMethod, "credit_card", "Credit card preserved");
  assertEqual(res.date, "2026-12-07", "Invalid date falls back to todayISO");
  assertEqual(res.entryType, "expense", "Regular expense");

  const settle = normalizeAiExpenseResult(
    { amount: 5000, category: "Credit Card Bills", date: "2026-12-06", note: "HDFC bill" },
    { categories: DEFAULT_CATEGORIES, todayISO: "2026-12-07", settlementCategories: ["Credit Card Bills"] }
  );
  assertEqual(settle.entryType, "transfer", "Settlement category sets transfer");
});

const summaryEl = document.getElementById("testSummary");
const listEl = document.getElementById("testResults");
const passedCount = results.filter((r) => r.passed).length;
const failedCount = results.length - passedCount;

summaryEl.textContent = `${passedCount}/${results.length} tests passed (${failedCount} failed)`;
summaryEl.className = `summary ${failedCount === 0 ? "pass" : "fail"}`;

for (const res of results) {
  const li = document.createElement("li");
  li.className = res.passed ? "pass" : "fail";
  li.textContent = res.passed ? `PASS: ${res.name}` : `FAIL: ${res.name} — ${res.error}`;
  listEl.appendChild(li);
}

window.__TEST_RESULTS__ = { total: results.length, passed: passedCount, failed: failedCount, results };
