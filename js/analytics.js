import { getCategoryColor, isSettlementCategory } from "./firebase-config.js";
import {
  enumerateDays,
  enumerateMonths,
  formatMonthLabel,
  formatShortDay,
  getBillingCycleRange
} from "./date-utils.js";

/**
 * Returns true when a transaction is a bill settlement / internal transfer
 * (e.g. paying a Credit Card Bill) and must be excluded from spending totals
 * so it does not double-count underlying credit card purchases.
 * @param {object} item
 * @param {string[]} [customSettlementCategories]
 * @returns {boolean}
 */
export function isExcludedFromSpendTotals(item, customSettlementCategories = []) {
  if (!item) return false;
  if (item.entryType === "transfer") return true;
  if (item.entryType === "expense") return false;
  return isSettlementCategory(item.category, customSettlementCategories);
}

/**
 * Filters expenses by inclusive date range, category, payment method, and text search,
 * then sorts by date or amount.
 * @param {Array<object>} expenses
 * @param {{
 *   startDate?: string,
 *   endDate?: string,
 *   category?: string,
 *   paymentMethod?: string,
 *   searchQuery?: string,
 *   sortBy?: "date"|"amount",
 *   sortDir?: "desc"|"asc"
 * }} options
 * @returns {Array<object>}
 */
export function filterExpenses(
  expenses,
  {
    startDate,
    endDate,
    category = "ALL",
    paymentMethod = "ALL",
    searchQuery = "",
    sortBy = "date",
    sortDir = "desc"
  }
) {
  const q = String(searchQuery || "").trim().toLowerCase();
  const dir = sortDir === "asc" ? 1 : -1;

  return expenses
    .filter((item) => {
      if (startDate && item.date < startDate) return false;
      if (endDate && item.date > endDate) return false;
      if (category && category !== "ALL" && item.category !== category) return false;
      if (paymentMethod && paymentMethod !== "ALL") {
        const itemMethod = item.paymentMethod === "credit_card" ? "credit_card" : "cash_bank";
        if (itemMethod !== paymentMethod) return false;
      }
      if (q) {
        const noteMatch = String(item.note || "").toLowerCase().includes(q);
        const catMatch = String(item.category || "").toLowerCase().includes(q);
        if (!noteMatch && !catMatch) return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (sortBy === "amount") {
        const diff = (Number(a.amount) || 0) - (Number(b.amount) || 0);
        if (diff !== 0) return diff * dir;
      }
      if (a.date !== b.date) return a.date.localeCompare(b.date) * dir;
      return ((a.createdAtMs || 0) - (b.createdAtMs || 0)) * dir;
    });
}

/**
 * Aggregates expenses by category, sorted descending by total spend.
 * Excludes bill-settlement / transfer entries by default to prevent double counting.
 * @param {Array<object>} expenses
 * @param {string[]} [allCategories]
 * @param {{ includeTransfers?: boolean }} [options]
 * @returns {Array<{ category: string, total: number, count: number, percentage: number, color: string }>}
 */
export function aggregateByCategory(
  expenses,
  allCategories = [],
  { includeTransfers = false, customSettlementCategories = [] } = {}
) {
  const map = new Map();
  let grandTotal = 0;

  for (const item of expenses) {
    if (!includeTransfers && isExcludedFromSpendTotals(item, customSettlementCategories)) continue;
    const amount = Number(item.amount) || 0;
    grandTotal += amount;
    const prev = map.get(item.category) || { category: item.category, total: 0, count: 0 };
    prev.total += amount;
    prev.count += 1;
    map.set(item.category, prev);
  }

  return Array.from(map.values())
    .map((entry) => ({
      ...entry,
      total: Math.round(entry.total * 100) / 100,
      percentage: grandTotal > 0 ? (entry.total / grandTotal) * 100 : 0,
      color: getCategoryColor(entry.category, allCategories)
    }))
    .sort((a, b) => b.total - a.total);
}

/**
 * Computes summary KPI totals across the selected view, today, and current month.
 * Bill settlements / transfers (e.g. Credit Card Bills) are excluded from spend totals
 * and tracked separately in settlementTotal / settlementCount.
 * @param {Array<object>} allExpenses
 * @param {Array<object>} filteredExpenses
 * @param {string} todayISO
 * @param {string[]} [allCategories]
 * @param {string[]} [customSettlementCategories]
 */
export function computeSummaryStats(
  allExpenses,
  filteredExpenses,
  todayISO,
  allCategories = [],
  customSettlementCategories = []
) {
  const monthPrefix = todayISO.slice(0, 7);
  let todayTotal = 0;
  let todayCount = 0;
  let monthTotal = 0;
  let monthCount = 0;
  let monthCreditCardTotal = 0;

  for (const item of allExpenses) {
    if (isExcludedFromSpendTotals(item, customSettlementCategories)) continue;
    const amount = Number(item.amount) || 0;
    if (item.date === todayISO) {
      todayTotal += amount;
      todayCount += 1;
    }
    if (item.date.startsWith(monthPrefix)) {
      monthTotal += amount;
      monthCount += 1;
      if (item.paymentMethod === "credit_card") {
        monthCreditCardTotal += amount;
      }
    }
  }

  let selectedTotal = 0;
  let selectedCount = 0;
  let settlementTotal = 0;
  let settlementCount = 0;
  for (const item of filteredExpenses) {
    const amount = Number(item.amount) || 0;
    if (isExcludedFromSpendTotals(item, customSettlementCategories)) {
      settlementTotal += amount;
      settlementCount += 1;
    } else {
      selectedTotal += amount;
      selectedCount += 1;
    }
  }

  const categories = aggregateByCategory(filteredExpenses, allCategories, {
    customSettlementCategories
  });
  const topCategory = categories.length > 0 ? categories[0] : null;

  return {
    selectedTotal: Math.round(selectedTotal * 100) / 100,
    selectedCount,
    settlementTotal: Math.round(settlementTotal * 100) / 100,
    settlementCount,
    todayTotal: Math.round(todayTotal * 100) / 100,
    todayCount,
    monthTotal: Math.round(monthTotal * 100) / 100,
    monthCount,
    monthCreditCardTotal: Math.round(monthCreditCardTotal * 100) / 100,
    topCategory
  };
}

/**
 * Builds Chart.js labels and category-wise datasets for daily or monthly trends.
 * @param {Array<object>} expenses
 * @param {"daily"|"monthly"} granularity
 * @param {string} startISO
 * @param {string} endISO
 * @param {string[]} [allCategories]
 * @returns {{ labels: string[], buckets: string[], datasets: Array<object> }}
 */
export function buildCategoryTrendSeries(
  expenses,
  granularity,
  startISO,
  endISO,
  allCategories = [],
  { includeTransfers = false, customSettlementCategories = [] } = {}
) {
  const buckets =
    granularity === "monthly"
      ? enumerateMonths(startISO, endISO)
      : enumerateDays(startISO, endISO);

  const labels = buckets.map((bucket) =>
    granularity === "monthly" ? formatMonthLabel(bucket) : formatShortDay(bucket)
  );

  const bucketIndex = new Map(buckets.map((b, i) => [b, i]));
  const categoryTotals = new Map();

  for (const item of expenses) {
    if (!includeTransfers && isExcludedFromSpendTotals(item, customSettlementCategories)) continue;
    if (item.date < startISO || item.date > endISO) continue;
    const key = granularity === "monthly" ? item.date.slice(0, 7) : item.date;
    const idx = bucketIndex.get(key);
    if (idx === undefined) continue;

    if (!categoryTotals.has(item.category)) {
      categoryTotals.set(item.category, new Array(buckets.length).fill(0));
    }
    const series = categoryTotals.get(item.category);
    series[idx] = Math.round((series[idx] + (Number(item.amount) || 0)) * 100) / 100;
  }

  const datasets = Array.from(categoryTotals.entries())
    .sort((a, b) => {
      const sumA = a[1].reduce((s, v) => s + v, 0);
      const sumB = b[1].reduce((s, v) => s + v, 0);
      return sumB - sumA;
    })
    .map(([category, data]) => {
      const color = getCategoryColor(category, allCategories);
      return {
        label: category,
        data,
        borderColor: color,
        backgroundColor: color,
        tension: 0.28,
        fill: false,
        borderWidth: 2.2,
        pointRadius: buckets.length > 20 ? 2 : 3.5,
        pointHoverRadius: 5
      };
    });

  return { labels, buckets, datasets };
}

/**
 * Escapes a single CSV field and neutralizes spreadsheet formula injection.
 * @param {unknown} value
 * @returns {string}
 */
export function escapeCsvCell(value) {
  let str = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

/**
 * Serializes filtered expenses to a CSV string.
 * @param {Array<object>} expenses
 * @param {string} currency
 * @returns {string}
 */
export function expensesToCsv(expenses, currency = "INR") {
  const header = [
    "Date",
    "Category",
    "Type",
    "Payment Method",
    `Amount (${currency})`,
    "Note"
  ].map(escapeCsvCell).join(",");
  const rows = expenses.map((item) => {
    const typeLabel = isExcludedFromSpendTotals(item) ? "Bill Settlement (Excluded)" : "Expense";
    const methodLabel = item.paymentMethod === "credit_card" ? "Credit Card" : "Cash / Bank";
    return [
      item.date,
      item.category,
      typeLabel,
      methodLabel,
      Number(item.amount).toFixed(2),
      item.note || ""
    ]
      .map(escapeCsvCell)
      .join(",");
  });
  return [header, ...rows].join("\r\n");
}

/**
 * Computes monthly budget progress (overall and per-category) for the month of `todayISO`.
 */
export function computeBudgetProgress(
  allExpenses,
  todayISO,
  monthlyBudget = 0,
  categoryBudgets = {},
  customSettlementCategories = []
) {
  const monthPrefix = todayISO.slice(0, 7);
  let monthSpent = 0;
  const byCategory = new Map();

  for (const item of allExpenses) {
    if (!item.date || !item.date.startsWith(monthPrefix)) continue;
    if (isExcludedFromSpendTotals(item, customSettlementCategories)) continue;
    const amount = Number(item.amount) || 0;
    monthSpent += amount;
    byCategory.set(item.category, (byCategory.get(item.category) || 0) + amount);
  }

  const getStatus = (spent, budget) => {
    if (budget <= 0) return "none";
    const ratio = spent / budget;
    if (ratio > 1) return "over";
    if (ratio >= 0.8) return "warn";
    return "ok";
  };

  const overallBudget = Number(monthlyBudget) || 0;
  const overall = overallBudget > 0
    ? {
        budget: overallBudget,
        spent: Math.round(monthSpent * 100) / 100,
        percentage: Math.round((monthSpent / overallBudget) * 1000) / 10,
        status: getStatus(monthSpent, overallBudget)
      }
    : null;

  const categories = Object.entries(categoryBudgets || {})
    .filter(([, limit]) => Number(limit) > 0)
    .map(([category, limit]) => {
      const budget = Number(limit);
      const spent = Math.round((byCategory.get(category) || 0) * 100) / 100;
      return {
        category,
        budget,
        spent,
        percentage: Math.round((spent / budget) * 1000) / 10,
        status: getStatus(spent, budget)
      };
    })
    .sort((a, b) => b.percentage - a.percentage);

  return { overall, categories };
}

/**
 * Computes credit card spend within the active statement billing cycle.
 */
export function computeCardCycleSummary(
  allExpenses,
  todayISO,
  statementDay = 0,
  customSettlementCategories = []
) {
  const { start, end } = getBillingCycleRange(todayISO, statementDay);
  let cycleCardSpend = 0;
  let cycleCardCount = 0;
  let cycleBillsPaid = 0;

  for (const item of allExpenses) {
    if (!item.date || item.date < start || item.date > end) continue;
    const amount = Number(item.amount) || 0;
    if (isExcludedFromSpendTotals(item, customSettlementCategories)) {
      cycleBillsPaid += amount;
      continue;
    }
    if (item.paymentMethod === "credit_card") {
      cycleCardSpend += amount;
      cycleCardCount += 1;
    }
  }

  return {
    cycleStart: start,
    cycleEnd: end,
    cycleCardSpend: Math.round(cycleCardSpend * 100) / 100,
    cycleCardCount,
    cycleBillsPaid: Math.round(cycleBillsPaid * 100) / 100
  };
}

/**
 * Parses CSV text (either exported by this app or simple Date,Category,Amount,Note)
 * into validated expense rows ready for batch import.
 */
export function parseCsvExpenses(csvText) {
  const text = String(csvText || "").replace(/^\uFEFF/, "").trim();
  if (!text) return { rows: [], errors: ["CSV file is empty."] };

  const parseLine = (line) => {
    const cells = [];
    let current = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (inQuotes) {
        if (ch === '"' && line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          current += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        cells.push(current.trim());
        current = "";
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    return cells.map((cell) => (cell.startsWith("'") && /^'[=+\-@\t\r]/.test(cell) ? cell.slice(1) : cell));
  };

  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    return { rows: [], errors: ["CSV needs a header row and at least one data row."] };
  }

  const headers = parseLine(lines[0]).map((h) => h.toLowerCase());
  const dateIdx = headers.findIndex((h) => h === "date");
  const catIdx = headers.findIndex((h) => h === "category");
  const typeIdx = headers.findIndex((h) => h === "type" || h === "entry type");
  const methodIdx = headers.findIndex((h) => h === "payment method" || h === "paymentmethod");
  const amountIdx = headers.findIndex((h) => h.startsWith("amount"));
  const noteIdx = headers.findIndex((h) => h === "note" || h === "notes" || h === "description");

  if (dateIdx < 0 || catIdx < 0 || amountIdx < 0) {
    return {
      rows: [],
      errors: ["CSV header must include Date, Category, and Amount columns."]
    };
  }

  const rows = [];
  const errors = [];

  for (let i = 1; i < lines.length; i += 1) {
    const cols = parseLine(lines[i]);
    const date = (cols[dateIdx] || "").trim();
    const category = (cols[catIdx] || "").trim().slice(0, 40);
    const rawAmount = String(cols[amountIdx] || "").replace(/[^0-9.-]/g, "");
    const amount = Math.round(Number(rawAmount) * 100) / 100;
    const note = noteIdx >= 0 ? (cols[noteIdx] || "").trim().slice(0, 120) : "";

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      errors.push(`Row ${i + 1}: invalid date "${date}" (expected YYYY-MM-DD).`);
      continue;
    }
    if (!category) {
      errors.push(`Row ${i + 1}: missing category.`);
      continue;
    }
    if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000) {
      errors.push(`Row ${i + 1}: invalid amount "${cols[amountIdx]}".`);
      continue;
    }

    const rawType = typeIdx >= 0 ? String(cols[typeIdx] || "").toLowerCase() : "";
    const entryType =
      rawType.includes("settlement") || rawType.includes("transfer") || isSettlementCategory(category)
        ? "transfer"
        : "expense";

    const rawMethod = methodIdx >= 0 ? String(cols[methodIdx] || "").toLowerCase() : "";
    const paymentMethod = rawMethod.includes("credit") ? "credit_card" : "cash_bank";

    rows.push({ date, category, amount, note, entryType, paymentMethod });
  }

  return { rows, errors };
}
