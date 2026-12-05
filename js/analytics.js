import { getCategoryColor, isSettlementCategory } from "./firebase-config.js";
import {
  enumerateDays,
  enumerateMonths,
  formatMonthLabel,
  formatShortDay
} from "./date-utils.js";

/**
 * Returns true when a transaction is a bill settlement / internal transfer
 * (e.g. paying a Credit Card Bill) and must be excluded from spending totals
 * so it does not double-count underlying credit card purchases.
 * @param {object} item
 * @returns {boolean}
 */
export function isExcludedFromSpendTotals(item) {
  if (!item) return false;
  if (item.entryType === "transfer") return true;
  if (item.entryType === "expense") return false;
  return isSettlementCategory(item.category);
}

/**
 * Filters expenses by inclusive date range and optional category.
 * @param {Array<object>} expenses
 * @param {{ startDate: string, endDate: string, category?: string }} options
 * @returns {Array<object>}
 */
export function filterExpenses(expenses, { startDate, endDate, category = "ALL" }) {
  return expenses
    .filter((item) => {
      if (startDate && item.date < startDate) return false;
      if (endDate && item.date > endDate) return false;
      if (category && category !== "ALL" && item.category !== category) return false;
      return true;
    })
    .sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return (b.createdAtMs || 0) - (a.createdAtMs || 0);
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
export function aggregateByCategory(expenses, allCategories = [], { includeTransfers = false } = {}) {
  const map = new Map();
  let grandTotal = 0;

  for (const item of expenses) {
    if (!includeTransfers && isExcludedFromSpendTotals(item)) continue;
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
 */
export function computeSummaryStats(allExpenses, filteredExpenses, todayISO, allCategories = []) {
  const monthPrefix = todayISO.slice(0, 7);
  let todayTotal = 0;
  let todayCount = 0;
  let monthTotal = 0;
  let monthCount = 0;
  let monthCreditCardTotal = 0;

  for (const item of allExpenses) {
    if (isExcludedFromSpendTotals(item)) continue;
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
    if (isExcludedFromSpendTotals(item)) {
      settlementTotal += amount;
      settlementCount += 1;
    } else {
      selectedTotal += amount;
      selectedCount += 1;
    }
  }

  const categories = aggregateByCategory(filteredExpenses, allCategories);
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
  { includeTransfers = false } = {}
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
    if (!includeTransfers && isExcludedFromSpendTotals(item)) continue;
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
