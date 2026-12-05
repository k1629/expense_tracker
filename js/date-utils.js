import { CURRENCY_META } from "./firebase-config.js";

/**
 * Formats a Date object into a local calendar YYYY-MM-DD string.
 * Avoids Date.toISOString() which shifts dates into UTC.
 * @param {Date} [date]
 * @returns {string}
 */
export function toLocalISODate(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Returns today's local calendar date as YYYY-MM-DD.
 * @param {Date} [now]
 * @returns {string}
 */
export function getTodayLocalISO(now = new Date()) {
  return toLocalISODate(now);
}

/**
 * Parses a YYYY-MM-DD string into a local Date at noon to avoid DST midnight edge cases.
 * @param {string} isoDate
 * @returns {Date}
 */
export function parseLocalISODate(isoDate) {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}

/**
 * Returns [startISO, endISO] for the Monday-Sunday week containing anchorISO.
 * @param {string} anchorISO
 * @returns {{ start: string, end: string }}
 */
export function getWeekRange(anchorISO) {
  const d = parseLocalISODate(anchorISO);
  const day = d.getDay(); // 0 = Sun, 1 = Mon, ...
  const diffToMon = day === 0 ? -6 : 1 - day;
  const start = new Date(d);
  start.setDate(d.getDate() + diffToMon);
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  return { start: toLocalISODate(start), end: toLocalISODate(end) };
}

/**
 * Returns [startISO, endISO] for the calendar month of anchorISO (YYYY-MM-DD).
 * @param {string} anchorISO
 * @returns {{ start: string, end: string, monthPrefix: string }}
 */
export function getMonthRange(anchorISO) {
  const [year, month] = anchorISO.split("-").map(Number);
  const start = new Date(year, month - 1, 1, 12, 0, 0, 0);
  const end = new Date(year, month, 0, 12, 0, 0, 0);
  const monthPrefix = `${year}-${String(month).padStart(2, "0")}`;
  return { start: toLocalISODate(start), end: toLocalISODate(end), monthPrefix };
}

/**
 * Returns [startISO, endISO] for the current credit card billing cycle ending on `statementDay` (1..31).
 * For example, if statementDay is 15 and anchorISO is 2026-12-20, cycle is 2026-12-16 to 2027-01-15.
 * If anchorISO is 2026-12-10, cycle is 2026-11-16 to 2026-12-15.
 * @param {string} anchorISO
 * @param {number} statementDay
 * @returns {{ start: string, end: string }}
 */
export function getBillingCycleRange(anchorISO, statementDay) {
  const dayNum = Math.floor(Number(statementDay) || 0);
  if (dayNum < 1 || dayNum > 31) {
    const { start, end } = getMonthRange(anchorISO);
    return { start, end };
  }

  const clampedDate = (year, monthIndex, targetDay) => {
    const lastDay = new Date(year, monthIndex + 1, 0, 12, 0, 0, 0).getDate();
    return new Date(year, monthIndex, Math.min(targetDay, lastDay), 12, 0, 0, 0);
  };

  const [year, month, day] = anchorISO.split("-").map(Number);
  const currentMonthClose = clampedDate(year, month - 1, dayNum);
  const anchorDate = parseLocalISODate(anchorISO);

  let cycleEnd;
  let prevClose;
  if (anchorDate <= currentMonthClose) {
    cycleEnd = currentMonthClose;
    prevClose = clampedDate(year, month - 2, dayNum);
  } else {
    cycleEnd = clampedDate(year, month, dayNum);
    prevClose = currentMonthClose;
  }

  const cycleStart = new Date(prevClose);
  cycleStart.setDate(prevClose.getDate() + 1);
  return { start: toLocalISODate(cycleStart), end: toLocalISODate(cycleEnd) };
}

/**
 * Returns [startISO, endISO] spanning the last `count` calendar months inclusive of anchorISO's month.
 * @param {string} anchorISO
 * @param {number} [count=6]
 * @returns {{ start: string, end: string }}
 */
export function getLastNMonthsRange(anchorISO, count = 6) {
  const [year, month] = anchorISO.split("-").map(Number);
  const start = new Date(year, month - count, 1, 12, 0, 0, 0);
  const end = new Date(year, month, 0, 12, 0, 0, 0);
  return { start: toLocalISODate(start), end: toLocalISODate(end) };
}

/**
 * Enumerates all YYYY-MM-DD dates from startISO to endISO inclusive.
 * @param {string} startISO
 * @param {string} endISO
 * @returns {string[]}
 */
export function enumerateDays(startISO, endISO) {
  const days = [];
  const cursor = parseLocalISODate(startISO);
  const end = parseLocalISODate(endISO);
  while (cursor <= end) {
    days.push(toLocalISODate(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return days;
}

/**
 * Enumerates all YYYY-MM months from startISO to endISO inclusive.
 * @param {string} startISO
 * @param {string} endISO
 * @returns {string[]}
 */
export function enumerateMonths(startISO, endISO) {
  const [sy, sm] = startISO.split("-").map(Number);
  const [ey, em] = endISO.split("-").map(Number);
  const months = [];
  let y = sy;
  let m = sm;
  while (y < ey || (y === ey && m <= em)) {
    months.push(`${y}-${String(m).padStart(2, "0")}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return months;
}

/**
 * Formats YYYY-MM-DD for display (e.g., "03 Dec 2026").
 * @param {string} isoDate
 * @returns {string}
 */
export function formatDisplayDate(isoDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  return new Intl.DateTimeFormat(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric"
  }).format(parseLocalISODate(isoDate));
}

/**
 * Formats YYYY-MM-DD as short day label (e.g., "03 Dec").
 * @param {string} isoDate
 * @returns {string}
 */
export function formatShortDay(isoDate) {
  return new Intl.DateTimeFormat(undefined, {
    day: "2-digit",
    month: "short"
  }).format(parseLocalISODate(isoDate));
}

/**
 * Formats YYYY-MM for chart labels (e.g., "Dec 2026").
 * @param {string} yearMonth
 * @returns {string}
 */
export function formatMonthLabel(yearMonth) {
  const [y, m] = yearMonth.split("-").map(Number);
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    year: "numeric"
  }).format(new Date(y, m - 1, 1, 12, 0, 0, 0));
}

/**
 * Formats a numeric amount in the specified currency code.
 * @param {number} amount
 * @param {string} [currencyCode="INR"]
 * @returns {string}
 */
export function formatCurrency(amount, currencyCode = "INR") {
  const meta = CURRENCY_META[currencyCode] || CURRENCY_META.INR;
  const maxFrac = currencyCode === "JPY" ? 0 : 2;
  return new Intl.NumberFormat(meta.locale, {
    style: "currency",
    currency: currencyCode,
    minimumFractionDigits: currencyCode === "JPY" ? 0 : 2,
    maximumFractionDigits: maxFrac
  }).format(Number(amount) || 0);
}
