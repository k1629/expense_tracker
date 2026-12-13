import {
  CURRENCY_META,
  DEFAULT_CATEGORIES,
  getCategoryColor,
  isFirebaseConfigured,
  isSettlementCategory
} from "./firebase-config.js";
import {
  formatCurrency,
  formatDisplayDate,
  formatMonthLabel,
  formatShortDay,
  getLastNMonthsRange,
  getMonthRange,
  getTodayLocalISO,
  getWeekRange
} from "./date-utils.js";
import {
  aggregateByCategory,
  buildCategoryTrendSeries,
  computeBudgetProgress,
  computeCardCycleSummary,
  computeSummaryStats,
  expensesToCsv,
  filterExpenses,
  isExcludedFromSpendTotals,
  parseCsvExpenses
} from "./analytics.js";
import {
  addExpense,
  deleteExpense,
  extractExpenseWithFirebaseAI,
  formatFirebaseError,
  importExpensesBatch,
  prewarmFirebaseAI,
  saveUserProfile,
  sendPasswordReset,
  signInWithEmail,
  signInWithGoogle,
  signOutUser,
  signUpWithEmail,
  subscribeAuthState,
  subscribeExpenses,
  subscribeUserProfile,
  updateExpense
} from "./firebase-client.js";
import { renderCategoryDonutChart, renderCategoryTrendChart } from "./charts.js";
import { evaluateAmountExpression, parseQuickExpenseInput } from "./quick-parse.js";
import { blobToBase64, isAudioRecordingSupported, startVoiceCapture } from "./voice-ai.js";

const THEME_STORAGE_KEY = "expense_tracker_theme";
const IOS_TIP_DISMISSED_KEY = "expense_tracker_ios_tip_dismissed";
const LAST_METHOD_STORAGE_KEY = "expense_tracker_last_method";
const HAS_SESSION_HINT_KEY = "expense_tracker_has_session";

const state = {
  user: null,
  profile: {
    displayName: "",
    currency: "INR",
    customCategories: [],
    hiddenDefaultCategories: [],
    settlementCategories: [],
    monthlyBudget: 0,
    categoryBudgets: {},
    cardStatementDay: 0,
    recurringTemplates: []
  },
  draftCustomCategories: [],
  draftHiddenDefaults: [],
  draftSettlementCategories: [],
  draftCategoryBudgets: {},
  expenses: [],
  loadingExpenses: false,
  period: "day", // "day" | "week" | "month" | "6months" | "custom"
  filterDate: getTodayLocalISO(),
  filterStartDate: getTodayLocalISO(),
  filterEndDate: getTodayLocalISO(),
  filterCategory: "ALL",
  filterPaymentMethod: "ALL",
  filterSearch: "",
  sortBy: "date",
  sortDir: "desc",
  visibleLimit: 25,
  historyWindow: "18m",
  pendingCsvRows: [],
  authResolved: false,
  trendGranularity: "daily", // "daily" | "monthly"
  trendChartType: "line", // "line" | "bar"
  pendingDeleteId: null,
  deferredInstallPrompt: null,
  unsubProfile: null,
  unsubExpenses: null
};

const el = {
  setupBanner: document.getElementById("setupBanner"),
  authView: document.getElementById("authView"),
  appView: document.getElementById("appView"),
  tabSignIn: document.getElementById("tabSignIn"),
  tabSignUp: document.getElementById("tabSignUp"),
  googleSignInBtn: document.getElementById("googleSignInBtn"),
  signInForm: document.getElementById("signInForm"),
  signUpForm: document.getElementById("signUpForm"),
  signInEmail: document.getElementById("signInEmail"),
  signInPassword: document.getElementById("signInPassword"),
  signInSubmitBtn: document.getElementById("signInSubmitBtn"),
  signUpName: document.getElementById("signUpName"),
  signUpEmail: document.getElementById("signUpEmail"),
  signUpPassword: document.getElementById("signUpPassword"),
  signUpCurrency: document.getElementById("signUpCurrency"),
  signUpSubmitBtn: document.getElementById("signUpSubmitBtn"),
  authError: document.getElementById("authError"),
  authInfo: document.getElementById("authInfo"),
  openResetDialogBtn: document.getElementById("openResetDialogBtn"),
  authInstallBtn: document.getElementById("authInstallBtn"),
  iosInstallTip: document.getElementById("iosInstallTip"),
  dismissIosTipBtn: document.getElementById("dismissIosTipBtn"),

  userBadge: document.getElementById("userBadge"),
  userMenu: document.getElementById("userMenu"),
  userMenuIdentity: document.getElementById("userMenuIdentity"),
  installAppBtn: document.getElementById("installAppBtn"),
  themeToggleBtn: document.getElementById("themeToggleBtn"),
  settingsBtn: document.getElementById("settingsBtn"),
  signOutBtn: document.getElementById("signOutBtn"),

  expenseForm: document.getElementById("expenseForm"),
  quickAddInput: document.getElementById("quickAddInput"),
  quickVoiceBtn: document.getElementById("quickVoiceBtn"),
  quickVoiceLabel: document.getElementById("quickVoiceLabel"),
  quickClearBtn: document.getElementById("quickClearBtn"),
  quickParseStatus: document.getElementById("quickParseStatus"),
  expenseDate: document.getElementById("expenseDate"),
  entryDateButtons: Array.from(document.querySelectorAll("[data-entry-date]")),
  resetDateTodayBtn: document.getElementById("resetDateTodayBtn"),
  openRecurringBtn: document.getElementById("openRecurringBtn"),
  expenseAmount: document.getElementById("expenseAmount"),
  amountNudgeButtons: Array.from(document.querySelectorAll("[data-amount-nudge]")),
  clearAmountBtn: document.getElementById("clearAmountBtn"),
  amountCurrencyLabel: document.getElementById("amountCurrencyLabel"),
  amountCurrencySymbol: document.getElementById("amountCurrencySymbol"),
  categoryPillGrid: document.getElementById("categoryPillGrid"),
  expenseCategory: document.getElementById("expenseCategory"),
  entryMethodButtons: Array.from(document.querySelectorAll("[data-entry-method]")),
  expensePaymentMethod: document.getElementById("expensePaymentMethod"),
  expenseNote: document.getElementById("expenseNote"),
  expenseIsSettlement: document.getElementById("expenseIsSettlement"),
  expenseFormError: document.getElementById("expenseFormError"),
  saveExpenseBtn: document.getElementById("saveExpenseBtn"),
  fabAddExpense: document.getElementById("fabAddExpense"),

  kpiSelectedLabel: document.getElementById("kpiSelectedLabel"),
  kpiSelectedTotal: document.getElementById("kpiSelectedTotal"),
  kpiSelectedMeta: document.getElementById("kpiSelectedMeta"),
  kpiTodayTotal: document.getElementById("kpiTodayTotal"),
  kpiTodayMeta: document.getElementById("kpiTodayMeta"),
  kpiMonthTotal: document.getElementById("kpiMonthTotal"),
  kpiMonthMeta: document.getElementById("kpiMonthMeta"),
  kpiTopCategory: document.getElementById("kpiTopCategory"),
  kpiTopCategoryMeta: document.getElementById("kpiTopCategoryMeta"),

  periodButtons: Array.from(document.querySelectorAll("[data-period]")),
  singleDateControl: document.getElementById("singleDateControl"),
  customRangeControls: document.getElementById("customRangeControls"),
  filterDate: document.getElementById("filterDate"),
  filterStartDate: document.getElementById("filterStartDate"),
  filterEndDate: document.getElementById("filterEndDate"),
  filterCategory: document.getElementById("filterCategory"),
  filterPaymentMethod: document.getElementById("filterPaymentMethod"),
  filterSearch: document.getElementById("filterSearch"),
  historyWindowSelect: document.getElementById("historyWindowSelect"),
  importCsvInput: document.getElementById("importCsvInput"),
  importCsvBtn: document.getElementById("importCsvBtn"),
  exportCsvBtn: document.getElementById("exportCsvBtn"),

  budgetSummarySubtitle: document.getElementById("budgetSummarySubtitle"),
  openBudgetSettingsBtn: document.getElementById("openBudgetSettingsBtn"),
  overallBudgetWrap: document.getElementById("overallBudgetWrap"),
  overallBudgetText: document.getElementById("overallBudgetText"),
  overallBudgetFill: document.getElementById("overallBudgetFill"),
  categoryBudgetList: document.getElementById("categoryBudgetList"),
  budgetEmptyHint: document.getElementById("budgetEmptyHint"),
  cardCycleDates: document.getElementById("cardCycleDates"),
  quickPayCardBillBtn: document.getElementById("quickPayCardBillBtn"),
  cardCycleSpendValue: document.getElementById("cardCycleSpendValue"),
  cardCycleCountMeta: document.getElementById("cardCycleCountMeta"),
  cardCycleBillsPaidValue: document.getElementById("cardCycleBillsPaidValue"),

  breakdownSubtitle: document.getElementById("breakdownSubtitle"),
  categoryDonutChart: document.getElementById("categoryDonutChart"),
  donutEmptyState: document.getElementById("donutEmptyState"),
  categoryBreakdownList: document.getElementById("categoryBreakdownList"),

  trendSubtitle: document.getElementById("trendSubtitle"),
  granularityButtons: Array.from(document.querySelectorAll("[data-granularity]")),
  chartTypeButtons: Array.from(document.querySelectorAll("[data-chart-type]")),
  categoryTrendChart: document.getElementById("categoryTrendChart"),
  trendEmptyState: document.getElementById("trendEmptyState"),

  historySubtitle: document.getElementById("historySubtitle"),
  historyCountBadge: document.getElementById("historyCountBadge"),
  expenseLoadingState: document.getElementById("expenseLoadingState"),
  expenseEmptyState: document.getElementById("expenseEmptyState"),
  expenseTableWrap: document.getElementById("expenseTableWrap"),
  expenseTableBody: document.getElementById("expenseTableBody"),
  sortDateBtn: document.getElementById("sortDateBtn"),
  sortAmountBtn: document.getElementById("sortAmountBtn"),
  loadMoreWrap: document.getElementById("loadMoreWrap"),
  loadMoreBtn: document.getElementById("loadMoreBtn"),

  editExpenseDialog: document.getElementById("editExpenseDialog"),
  editExpenseForm: document.getElementById("editExpenseForm"),
  editExpenseId: document.getElementById("editExpenseId"),
  editExpenseDate: document.getElementById("editExpenseDate"),
  editExpenseAmount: document.getElementById("editExpenseAmount"),
  editExpenseCategory: document.getElementById("editExpenseCategory"),
  editExpensePaymentMethod: document.getElementById("editExpensePaymentMethod"),
  editExpenseNote: document.getElementById("editExpenseNote"),
  editExpenseIsSettlement: document.getElementById("editExpenseIsSettlement"),
  editExpenseError: document.getElementById("editExpenseError"),
  editSaveBtn: document.getElementById("editSaveBtn"),

  deleteConfirmDialog: document.getElementById("deleteConfirmDialog"),
  deleteConfirmText: document.getElementById("deleteConfirmText"),
  confirmDeleteBtn: document.getElementById("confirmDeleteBtn"),

  settingsDialog: document.getElementById("settingsDialog"),
  settingsForm: document.getElementById("settingsForm"),
  settingsDisplayName: document.getElementById("settingsDisplayName"),
  settingsCurrency: document.getElementById("settingsCurrency"),
  settingsMonthlyBudget: document.getElementById("settingsMonthlyBudget"),
  settingsCardStatementDay: document.getElementById("settingsCardStatementDay"),
  defaultCategoryToggles: document.getElementById("defaultCategoryToggles"),
  newCustomCategoryInput: document.getElementById("newCustomCategoryInput"),
  addCustomCategoryBtn: document.getElementById("addCustomCategoryBtn"),
  customCategoryList: document.getElementById("customCategoryList"),
  categoryBudgetInputs: document.getElementById("categoryBudgetInputs"),
  settingsError: document.getElementById("settingsError"),
  saveSettingsBtn: document.getElementById("saveSettingsBtn"),

  recurringDialog: document.getElementById("recurringDialog"),
  recurringAddForm: document.getElementById("recurringAddForm"),
  recurringCategory: document.getElementById("recurringCategory"),
  recurringAmount: document.getElementById("recurringAmount"),
  recurringMethod: document.getElementById("recurringMethod"),
  recurringDay: document.getElementById("recurringDay"),
  recurringNote: document.getElementById("recurringNote"),
  recurringList: document.getElementById("recurringList"),
  recurringError: document.getElementById("recurringError"),
  logAllRecurringBtn: document.getElementById("logAllRecurringBtn"),

  importCsvDialog: document.getElementById("importCsvDialog"),
  importCsvSummary: document.getElementById("importCsvSummary"),
  importCsvErrors: document.getElementById("importCsvErrors"),
  importCsvPreviewWrap: document.getElementById("importCsvPreviewWrap"),
  importCsvPreviewBody: document.getElementById("importCsvPreviewBody"),
  confirmImportCsvBtn: document.getElementById("confirmImportCsvBtn"),

  resetPasswordDialog: document.getElementById("resetPasswordDialog"),
  resetPasswordForm: document.getElementById("resetPasswordForm"),
  resetEmailInput: document.getElementById("resetEmailInput"),
  resetError: document.getElementById("resetError"),
  sendResetBtn: document.getElementById("sendResetBtn"),

  toastRegion: document.getElementById("toastRegion")
};

function getAllCategories() {
  const hiddenSet = new Set(state.profile.hiddenDefaultCategories || []);
  const seen = new Set();
  const merged = [];
  for (const cat of DEFAULT_CATEGORIES) {
    if (!hiddenSet.has(cat) && !seen.has(cat)) {
      seen.add(cat);
      merged.push(cat);
    }
  }
  for (const cat of state.profile.customCategories || []) {
    if (cat && !seen.has(cat)) {
      seen.add(cat);
      merged.push(cat);
    }
  }
  return merged.length > 0 ? merged : ["Other"];
}

function showAlert(target, message) {
  if (!message) {
    target.textContent = "";
    target.hidden = true;
    return;
  }
  target.textContent = message;
  target.hidden = false;
}

function showToast(message) {
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.textContent = message;
  el.toastRegion.appendChild(toast);
  window.setTimeout(() => {
    toast.remove();
  }, 3200);
}

function applySavedTheme() {
  const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
  if (saved === "light" || saved === "dark") {
    document.documentElement.setAttribute("data-theme", saved);
  }
}

function toggleTheme() {
  const current = document.documentElement.getAttribute("data-theme");
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const effectiveDark = current ? current === "dark" : prefersDark;
  const next = effectiveDark ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  window.localStorage.setItem(THEME_STORAGE_KEY, next);
  renderDashboard();
}

function populateCategorySelects() {
  const categories = getAllCategories();
  const selects = [el.expenseCategory, el.editExpenseCategory, el.recurringCategory].filter(Boolean);

  for (const select of selects) {
    const prev = select.value;
    select.replaceChildren();
    for (const cat of categories) {
      const opt = document.createElement("option");
      opt.value = cat;
      opt.textContent = cat;
      select.appendChild(opt);
    }
    if (prev && categories.includes(prev)) {
      select.value = prev;
    }
  }

  const prevFilter = el.filterCategory.value || "ALL";
  el.filterCategory.replaceChildren();
  const allOpt = document.createElement("option");
  allOpt.value = "ALL";
  allOpt.textContent = "All Categories";
  el.filterCategory.appendChild(allOpt);
  for (const cat of categories) {
    const opt = document.createElement("option");
    opt.value = cat;
    opt.textContent = cat;
    el.filterCategory.appendChild(opt);
  }
  el.filterCategory.value =
    prevFilter === "ALL" || categories.includes(prevFilter) ? prevFilter : "ALL";
  state.filterCategory = el.filterCategory.value;
  renderCategoryPills();
}

function getOffsetLocalISO(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function syncEntryDatePills() {
  const val = el.expenseDate.value;
  const todayISO = getTodayLocalISO();
  const yesterdayISO = getOffsetLocalISO(-1);
  for (const btn of el.entryDateButtons) {
    const mode = btn.dataset.entryDate;
    const active = (mode === "today" && val === todayISO) || (mode === "yesterday" && val === yesterdayISO);
    btn.classList.toggle("is-active", active);
  }
}

function setEntryDate(isoDate) {
  el.expenseDate.value = isoDate;
  syncEntryDatePills();
}

function setEntryMethod(method, persist = true) {
  const clean = method === "credit_card" ? "credit_card" : "cash_bank";
  el.expensePaymentMethod.value = clean;
  for (const btn of el.entryMethodButtons) {
    btn.classList.toggle("is-active", btn.dataset.entryMethod === clean);
  }
  if (persist) {
    window.localStorage.setItem(LAST_METHOD_STORAGE_KEY, clean);
  }
}

function selectEntryCategory(cat) {
  if (!cat) return;
  if (Array.from(el.expenseCategory.options).some((o) => o.value === cat)) {
    el.expenseCategory.value = cat;
  }
  el.expenseIsSettlement.checked = isSettlementCategory(
    el.expenseCategory.value,
    state.profile.settlementCategories
  );
  renderCategoryPills();
}

function renderCategoryPills() {
  if (!el.categoryPillGrid) return;
  const categories = getAllCategories();
  const selected = el.expenseCategory.value || categories[0];
  el.categoryPillGrid.replaceChildren();

  for (const cat of categories) {
    const btn = document.createElement("button");
    btn.type = "button";
    const isActive = cat === selected;
    btn.className = `cat-select-pill${isActive ? " is-active" : ""}`;
    btn.setAttribute("aria-pressed", String(isActive));

    const dot = document.createElement("span");
    dot.className = "cat-dot";
    dot.style.backgroundColor = isActive ? "#ffffff" : getCategoryColor(cat, categories);

    const text = document.createElement("span");
    text.textContent = cat;

    btn.append(dot, text);
    btn.addEventListener("click", () => selectEntryCategory(cat));
    el.categoryPillGrid.appendChild(btn);
  }
}

function applyParsedFields(parsed, sourceLabel = "Auto-filled") {
  if (parsed.amount !== null && parsed.amount !== undefined) {
    el.expenseAmount.value = String(parsed.amount);
  }
  if (parsed.date) {
    setEntryDate(parsed.date);
  }
  if (parsed.category) {
    selectEntryCategory(parsed.category);
  }
  if (parsed.paymentMethod) {
    setEntryMethod(parsed.paymentMethod, false);
  }
  if (parsed.note) {
    el.expenseNote.value = parsed.note;
  }
  if (parsed.entryType === "transfer") {
    el.expenseIsSettlement.checked = true;
  }

  const summaryParts = [];
  if (parsed.amount !== null && parsed.amount !== undefined) {
    summaryParts.push(formatCurrency(parsed.amount, state.profile.currency || "INR"));
  }
  if (parsed.category) summaryParts.push(parsed.category);
  if (parsed.paymentMethod) {
    summaryParts.push(parsed.paymentMethod === "credit_card" ? "Credit Card" : "Cash / Bank");
  }
  if (parsed.date) summaryParts.push(formatDisplayDate(parsed.date));
  if (parsed.note) summaryParts.push(`"${parsed.note}"`);

  if (summaryParts.length > 0) {
    el.quickParseStatus.classList.remove("is-working", "is-error");
    showAlert(el.quickParseStatus, `${sourceLabel}: ${summaryParts.join(" · ")} — press Enter to save`);
  } else {
    el.quickParseStatus.classList.remove("is-working", "is-error");
    showAlert(el.quickParseStatus, "");
  }
}

function applyQuickParse(rawText) {
  const trimmed = String(rawText || "").trim();
  if (!trimmed) {
    showAlert(el.quickParseStatus, "");
    return;
  }

  const parsed = parseQuickExpenseInput(trimmed, {
    categories: getAllCategories(),
    todayISO: getTodayLocalISO(),
    settlementCategories: state.profile.settlementCategories
  });
  applyParsedFields(parsed, "Auto-filled");
}

function getActiveDateRange() {
  const todayISO = getTodayLocalISO();
  switch (state.period) {
    case "day": {
      const d = state.filterDate || todayISO;
      return { startDate: d, endDate: d, label: d === todayISO ? "Today" : formatDisplayDate(d) };
    }
    case "week": {
      const range = getWeekRange(todayISO);
      return { startDate: range.start, endDate: range.end, label: "This Week" };
    }
    case "month": {
      const range = getMonthRange(todayISO);
      return {
        startDate: range.start,
        endDate: range.end,
        label: formatMonthLabel(todayISO.slice(0, 7))
      };
    }
    case "6months": {
      const range = getLastNMonthsRange(todayISO, 6);
      return { startDate: range.start, endDate: range.end, label: "Last 6 Months" };
    }
    case "custom": {
      let start = state.filterStartDate || todayISO;
      let end = state.filterEndDate || todayISO;
      if (start > end) {
        [start, end] = [end, start];
      }
      return {
        startDate: start,
        endDate: end,
        label: `${formatDisplayDate(start)} – ${formatDisplayDate(end)}`
      };
    }
    default:
      return { startDate: todayISO, endDate: todayISO, label: "Today" };
  }
}

function getTrendRange(activeRange) {
  const todayISO = getTodayLocalISO();
  if (state.trendGranularity === "monthly") {
    if (state.period === "6months" || state.period === "custom") {
      const startMonth = activeRange.startDate.slice(0, 7);
      const endMonth = activeRange.endDate.slice(0, 7);
      if (startMonth !== endMonth) {
        return {
          startDate: activeRange.startDate,
          endDate: activeRange.endDate,
          subtitle: `Monthly category trend (${formatMonthLabel(startMonth)} – ${formatMonthLabel(endMonth)})`
        };
      }
    }
    const anchor = state.period === "day" ? state.filterDate || todayISO : todayISO;
    const sixMonths = getLastNMonthsRange(anchor, 6);
    return {
      startDate: sixMonths.start,
      endDate: sixMonths.end,
      subtitle: "Monthly category trend (last 6 months)"
    };
  }

  // Daily granularity
  if (state.period === "day") {
    const anchor = state.filterDate || todayISO;
    const monthRange = getMonthRange(anchor);
    return {
      startDate: monthRange.start,
      endDate: monthRange.end,
      subtitle: `Daily category trend for ${formatMonthLabel(monthRange.monthPrefix)}`
    };
  }

  return {
    startDate: activeRange.startDate,
    endDate: activeRange.endDate,
    subtitle: `Daily category trend (${activeRange.label})`
  };
}

function updateCurrencyIndicators() {
  const code = state.profile.currency || "INR";
  const meta = CURRENCY_META[code] || CURRENCY_META.INR;
  el.amountCurrencyLabel.textContent = code;
  el.amountCurrencySymbol.textContent = meta.symbol;
}

function renderBreakdownList(aggregates, currency) {
  el.categoryBreakdownList.replaceChildren();
  if (!aggregates.length) return;

  for (const item of aggregates) {
    const li = document.createElement("li");
    li.className = "breakdown-item";

    const row = document.createElement("div");
    row.className = "breakdown-item__row";

    const nameWrap = document.createElement("span");
    nameWrap.className = "breakdown-item__name";
    const dot = document.createElement("span");
    dot.className = "cat-dot";
    dot.style.backgroundColor = item.color;
    const nameText = document.createElement("span");
    nameText.textContent = `${item.category} (${item.count})`;
    nameWrap.append(dot, nameText);

    const amountText = document.createElement("span");
    amountText.textContent = `${formatCurrency(item.total, currency)} · ${item.percentage.toFixed(1)}%`;

    row.append(nameWrap, amountText);

    const track = document.createElement("div");
    track.className = "breakdown-bar-track";
    const fill = document.createElement("div");
    fill.className = "breakdown-bar-fill";
    fill.style.width = `${Math.max(item.percentage, 2)}%`;
    fill.style.backgroundColor = item.color;
    track.appendChild(fill);

    li.append(row, track);
    el.categoryBreakdownList.appendChild(li);
  }
}

function renderExpenseTable(filtered, allCategories, currency) {
  el.expenseTableBody.replaceChildren();

  if (state.loadingExpenses) {
    el.expenseLoadingState.hidden = false;
    el.expenseEmptyState.hidden = true;
    el.expenseTableWrap.hidden = true;
    return;
  }

  el.expenseLoadingState.hidden = true;
  if (!filtered.length) {
    el.expenseEmptyState.hidden = false;
    el.expenseTableWrap.hidden = true;
    return;
  }

  el.expenseEmptyState.hidden = true;
  el.expenseTableWrap.hidden = false;

  const visibleItems = filtered.slice(0, state.visibleLimit);
  el.loadMoreWrap.hidden = filtered.length <= state.visibleLimit;
  if (!el.loadMoreWrap.hidden) {
    el.loadMoreBtn.textContent = `Show more (${filtered.length - state.visibleLimit} remaining)`;
  }

  for (const item of visibleItems) {
    const tr = document.createElement("tr");
    const isSettlement = isExcludedFromSpendTotals(item, state.profile.settlementCategories);
    if (isSettlement) {
      tr.className = "is-settlement-row";
    }

    const dateTd = document.createElement("td");
    dateTd.dataset.label = "Date";
    dateTd.textContent = formatDisplayDate(item.date);

    const catTd = document.createElement("td");
    catTd.dataset.label = "Category";
    const catPill = document.createElement("span");
    catPill.className = "cat-pill";
    const dot = document.createElement("span");
    dot.className = "cat-dot";
    dot.style.backgroundColor = getCategoryColor(item.category, allCategories);
    const catName = document.createElement("span");
    catName.textContent = item.category;
    catPill.append(dot, catName);
    catTd.appendChild(catPill);

    if (item.paymentMethod === "credit_card" || isSettlement) {
      const badges = document.createElement("span");
      badges.className = "entry-badges";
      if (item.paymentMethod === "credit_card") {
        const cardBadge = document.createElement("span");
        cardBadge.className = "entry-badge entry-badge--card";
        cardBadge.textContent = "Credit Card";
        badges.appendChild(cardBadge);
      }
      if (isSettlement) {
        const settlementBadge = document.createElement("span");
        settlementBadge.className = "entry-badge entry-badge--settlement";
        settlementBadge.textContent = "Settlement · Excluded";
        badges.appendChild(settlementBadge);
      }
      catTd.appendChild(badges);
    }

    const noteTd = document.createElement("td");
    noteTd.dataset.label = "Note";
    noteTd.className = item.note ? "" : "muted";
    noteTd.textContent = item.note || "—";

    const amountTd = document.createElement("td");
    amountTd.dataset.label = "Amount";
    amountTd.className = "num-col";
    amountTd.textContent = formatCurrency(item.amount, currency);

    const actionsTd = document.createElement("td");
    actionsTd.dataset.label = "Actions";
    actionsTd.className = "actions-col";
    const actionWrap = document.createElement("div");
    actionWrap.className = "row-actions";

    const repeatBtn = document.createElement("button");
    repeatBtn.type = "button";
    repeatBtn.className = "btn btn--ghost btn--sm";
    repeatBtn.textContent = "Repeat";
    repeatBtn.title = "Log this expense again for today";
    repeatBtn.addEventListener("click", async () => {
      if (!state.user) return;
      repeatBtn.disabled = true;
      try {
        const todayISO = getTodayLocalISO();
        await addExpense(state.user.uid, {
          date: todayISO,
          amount: item.amount,
          category: item.category,
          note: item.note || "",
          entryType: item.entryType || "expense",
          paymentMethod: item.paymentMethod || "cash_bank"
        });
        showToast(`Repeated ${item.category} (${formatCurrency(item.amount, currency)}) for Today`);
      } catch (err) {
        showToast(formatFirebaseError(err));
      } finally {
        repeatBtn.disabled = false;
      }
    });

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "btn btn--ghost btn--sm";
    editBtn.textContent = "Edit";
    editBtn.addEventListener("click", () => openEditDialog(item));

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "btn btn--ghost btn--sm";
    deleteBtn.textContent = "Delete";
    deleteBtn.addEventListener("click", () => openDeleteDialog(item));

    actionWrap.append(repeatBtn, editBtn, deleteBtn);
    actionsTd.appendChild(actionWrap);

    tr.append(dateTd, catTd, noteTd, amountTd, actionsTd);
    el.expenseTableBody.appendChild(tr);
  }
}

function renderBudgetAndCycleSection(todayISO, currency) {
  const settlementCats = state.profile.settlementCategories || [];
  const budgetData = computeBudgetProgress(
    state.expenses,
    todayISO,
    state.profile.monthlyBudget,
    state.profile.categoryBudgets,
    settlementCats
  );

  const hasAnyBudget = Boolean(budgetData.overall || budgetData.categories.length > 0);
  el.budgetEmptyHint.hidden = hasAnyBudget;
  el.overallBudgetWrap.hidden = !budgetData.overall;

  if (budgetData.overall) {
    const { spent, budget, percentage, status } = budgetData.overall;
    el.overallBudgetText.textContent = `${formatCurrency(spent, currency)} / ${formatCurrency(budget, currency)} (${percentage.toFixed(0)}%)`;
    el.overallBudgetFill.style.width = `${Math.min(100, percentage)}%`;
    el.overallBudgetFill.className = `budget-fill${status === "over" ? " is-over" : status === "warn" ? " is-warn" : ""}`;
    el.budgetSummarySubtitle.textContent = `${formatMonthLabel(todayISO.slice(0, 7))} spending vs. limits`;
  } else {
    el.budgetSummarySubtitle.textContent = "Set monthly & category limits in Settings";
  }

  el.categoryBudgetList.replaceChildren();
  for (const cat of budgetData.categories) {
    const li = document.createElement("li");
    li.className = "budget-cat-item";
    const meta = document.createElement("div");
    meta.className = "budget-row-meta";
    const name = document.createElement("span");
    name.className = "budget-label";
    name.textContent = cat.category;
    const figs = document.createElement("span");
    figs.className = "budget-figures";
    figs.textContent = `${formatCurrency(cat.spent, currency)} / ${formatCurrency(cat.budget, currency)}`;
    meta.append(name, figs);

    const track = document.createElement("div");
    track.className = "budget-track";
    const fill = document.createElement("div");
    fill.className = `budget-fill${cat.status === "over" ? " is-over" : cat.status === "warn" ? " is-warn" : ""}`;
    fill.style.width = `${Math.min(100, cat.percentage)}%`;
    track.appendChild(fill);

    li.append(meta, track);
    el.categoryBudgetList.appendChild(li);
  }

  const cycle = computeCardCycleSummary(
    state.expenses,
    todayISO,
    state.profile.cardStatementDay,
    settlementCats
  );
  el.cardCycleDates.textContent = `${formatDisplayDate(cycle.cycleStart)} – ${formatDisplayDate(cycle.cycleEnd)}`;
  el.cardCycleSpendValue.textContent = formatCurrency(cycle.cycleCardSpend, currency);
  el.cardCycleCountMeta.textContent = `${cycle.cycleCardCount} card transaction${cycle.cycleCardCount === 1 ? "" : "s"}`;
  el.cardCycleBillsPaidValue.textContent = formatCurrency(cycle.cycleBillsPaid, currency);

  el.quickPayCardBillBtn.hidden = cycle.cycleCardSpend <= 0;
  el.quickPayCardBillBtn.dataset.amount = String(cycle.cycleCardSpend);
}

function renderDashboard() {
  if (!state.user) return;
  const currency = state.profile.currency || "INR";
  const allCategories = getAllCategories();
  const settlementCats = state.profile.settlementCategories || [];
  const todayISO = getTodayLocalISO();
  const activeRange = getActiveDateRange();

  const filtered = filterExpenses(state.expenses, {
    startDate: activeRange.startDate,
    endDate: activeRange.endDate,
    category: state.filterCategory,
    paymentMethod: state.filterPaymentMethod,
    searchQuery: state.filterSearch,
    sortBy: state.sortBy,
    sortDir: state.sortDir
  });

  const stats = computeSummaryStats(
    state.expenses,
    filtered,
    todayISO,
    allCategories,
    settlementCats
  );

  el.kpiSelectedLabel.textContent = `${activeRange.label} Total`;
  el.kpiSelectedTotal.textContent = formatCurrency(stats.selectedTotal, currency);
  const selectedBaseMeta = `${stats.selectedCount} expense${stats.selectedCount === 1 ? "" : "s"}`;
  el.kpiSelectedMeta.textContent =
    stats.settlementCount > 0
      ? `${selectedBaseMeta} · Excludes ${formatCurrency(stats.settlementTotal, currency)} in settlements`
      : selectedBaseMeta;

  el.kpiTodayTotal.textContent = formatCurrency(stats.todayTotal, currency);
  el.kpiTodayMeta.textContent = `${formatDisplayDate(todayISO)} (${stats.todayCount})`;

  el.kpiMonthTotal.textContent = formatCurrency(stats.monthTotal, currency);
  const monthLabel = formatMonthLabel(todayISO.slice(0, 7));
  el.kpiMonthMeta.textContent =
    stats.monthCreditCardTotal > 0
      ? `${monthLabel} · Card: ${formatCurrency(stats.monthCreditCardTotal, currency)}`
      : monthLabel;

  if (stats.topCategory) {
    el.kpiTopCategory.textContent = stats.topCategory.category;
    el.kpiTopCategoryMeta.textContent = `${formatCurrency(stats.topCategory.total, currency)} (${stats.topCategory.percentage.toFixed(0)}%)`;
  } else {
    el.kpiTopCategory.textContent = "—";
    el.kpiTopCategoryMeta.textContent = "No expenses in view";
  }

  renderBudgetAndCycleSection(todayISO, currency);

  el.sortDateBtn.textContent = `Date ${state.sortBy === "date" ? (state.sortDir === "desc" ? "↓" : "↑") : "↕"}`;
  el.sortAmountBtn.textContent = `Amount ${state.sortBy === "amount" ? (state.sortDir === "desc" ? "↓" : "↑") : "↕"}`;

  const rangeSuffix =
    state.period === "week"
      ? ` (${formatShortDay(activeRange.startDate)} – ${formatShortDay(activeRange.endDate)})`
      : "";
  el.historySubtitle.textContent = `Showing ${activeRange.label}${rangeSuffix}${state.filterCategory !== "ALL" ? ` · ${state.filterCategory}` : ""}${state.filterSearch ? ` · "${state.filterSearch}"` : ""}`;
  el.historyCountBadge.textContent = `${filtered.length} item${filtered.length === 1 ? "" : "s"}`;
  renderExpenseTable(filtered, allCategories, currency);

  // Category breakdown
  const includeTransfers = isSettlementCategory(state.filterCategory, settlementCats);
  const aggregates = aggregateByCategory(filtered, allCategories, {
    includeTransfers,
    customSettlementCategories: settlementCats
  });
  el.breakdownSubtitle.textContent = `Category share for ${activeRange.label}`;
  el.donutEmptyState.hidden = aggregates.length > 0;
  renderBreakdownList(aggregates, currency);
  renderCategoryDonutChart(el.categoryDonutChart, aggregates, currency);

  // Category-wise trends over time
  const trendRange = getTrendRange(activeRange);
  const trendSource = filterExpenses(state.expenses, {
    startDate: trendRange.startDate,
    endDate: trendRange.endDate,
    category: state.filterCategory,
    paymentMethod: state.filterPaymentMethod,
    searchQuery: state.filterSearch
  });
  const trendSeries = buildCategoryTrendSeries(
    trendSource,
    state.trendGranularity,
    trendRange.startDate,
    trendRange.endDate,
    allCategories,
    { includeTransfers, customSettlementCategories: settlementCats }
  );
  el.trendSubtitle.textContent = trendRange.subtitle;
  el.trendEmptyState.hidden = trendSeries.datasets.length > 0;
  renderCategoryTrendChart(el.categoryTrendChart, trendSeries, state.trendChartType, currency);
}

function setPeriodMode(mode) {
  state.period = mode;
  state.visibleLimit = 25;
  for (const btn of el.periodButtons) {
    btn.classList.toggle("is-active", btn.dataset.period === mode);
  }
  el.singleDateControl.hidden = mode !== "day";
  el.customRangeControls.hidden = mode !== "custom";
  if (mode === "day") {
    const targetDate = state.filterDate || el.filterDate.value || getTodayLocalISO();
    state.filterDate = targetDate;
    el.filterDate.value = targetDate;
  }

  if (mode === "6months" && state.trendGranularity !== "monthly") {
    setTrendGranularity("monthly", false);
  } else if ((mode === "day" || mode === "week" || mode === "month") && state.trendGranularity !== "daily") {
    setTrendGranularity("daily", false);
  }
  renderDashboard();
}

function setTrendGranularity(granularity, rerender = true) {
  state.trendGranularity = granularity;
  for (const btn of el.granularityButtons) {
    btn.classList.toggle("is-active", btn.dataset.granularity === granularity);
  }
  if (rerender) renderDashboard();
}

function setTrendChartType(chartType) {
  state.trendChartType = chartType;
  for (const btn of el.chartTypeButtons) {
    btn.classList.toggle("is-active", btn.dataset.chartType === chartType);
  }
  renderDashboard();
}

function openEditDialog(item) {
  showAlert(el.editExpenseError, "");
  el.editExpenseId.value = item.id;
  el.editExpenseDate.value = item.date;
  el.editExpenseAmount.value = String(item.amount);
  const categoryName = String(item.category || "").trim();
  if (
    categoryName &&
    !Array.from(el.editExpenseCategory.options).some((opt) => opt.value === categoryName)
  ) {
    const fallbackOpt = document.createElement("option");
    fallbackOpt.value = categoryName;
    fallbackOpt.textContent = categoryName;
    el.editExpenseCategory.appendChild(fallbackOpt);
  }
  el.editExpenseCategory.value = categoryName;
  el.editExpensePaymentMethod.value = item.paymentMethod === "credit_card" ? "credit_card" : "cash_bank";
  el.editExpenseNote.value = item.note || "";
  el.editExpenseIsSettlement.checked = isExcludedFromSpendTotals(item, state.profile.settlementCategories);
  el.editExpenseDialog.showModal();
}

function openDeleteDialog(item) {
  state.pendingDeleteId = item.id;
  const currency = state.profile.currency || "INR";
  el.deleteConfirmText.textContent = `Delete ${item.category} expense of ${formatCurrency(item.amount, currency)} on ${formatDisplayDate(item.date)}?`;
  el.deleteConfirmDialog.showModal();
}

function renderDefaultCategoryToggles() {
  el.defaultCategoryToggles.replaceChildren();
  const hiddenSet = new Set(state.draftHiddenDefaults);
  for (const cat of DEFAULT_CATEGORIES) {
    const label = document.createElement("label");
    label.className = "default-cat-item";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = !hiddenSet.has(cat);
    cb.addEventListener("change", () => {
      if (cb.checked) {
        state.draftHiddenDefaults = state.draftHiddenDefaults.filter((c) => c !== cat);
      } else if (!state.draftHiddenDefaults.includes(cat)) {
        state.draftHiddenDefaults.push(cat);
      }
      renderCategoryBudgetInputs();
    });
    const span = document.createElement("span");
    span.textContent = cat;
    label.append(cb, span);
    el.defaultCategoryToggles.appendChild(label);
  }
}

function renderCustomCategoryTags() {
  el.customCategoryList.replaceChildren();
  const settlementSet = new Set(state.draftSettlementCategories);
  for (const cat of state.draftCustomCategories) {
    const li = document.createElement("li");
    li.className = "tag-chip";
    const span = document.createElement("span");
    span.textContent = cat;

    const settleBtn = document.createElement("button");
    settleBtn.type = "button";
    const isSettle = settlementSet.has(cat);
    settleBtn.className = `tag-chip__toggle${isSettle ? " is-active" : ""}`;
    settleBtn.textContent = isSettle ? "Settlement ✓" : "Settlement";
    settleBtn.title = "Toggle whether this category is excluded from expense totals";
    settleBtn.addEventListener("click", () => {
      if (state.draftSettlementCategories.includes(cat)) {
        state.draftSettlementCategories = state.draftSettlementCategories.filter((c) => c !== cat);
      } else {
        state.draftSettlementCategories.push(cat);
      }
      renderCustomCategoryTags();
      renderCategoryBudgetInputs();
    });

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.setAttribute("aria-label", `Remove ${cat}`);
    removeBtn.textContent = "✕";
    removeBtn.addEventListener("click", () => {
      state.draftCustomCategories = state.draftCustomCategories.filter((c) => c !== cat);
      state.draftSettlementCategories = state.draftSettlementCategories.filter((c) => c !== cat);
      delete state.draftCategoryBudgets[cat];
      renderCustomCategoryTags();
      renderCategoryBudgetInputs();
    });
    li.append(span, settleBtn, removeBtn);
    el.customCategoryList.appendChild(li);
  }
}

function renderCategoryBudgetInputs() {
  el.categoryBudgetInputs.replaceChildren();
  const hiddenSet = new Set(state.draftHiddenDefaults);
  const settlementSet = new Set(state.draftSettlementCategories);
  const cats = [
    ...DEFAULT_CATEGORIES.filter((c) => !hiddenSet.has(c)),
    ...state.draftCustomCategories
  ].filter((c) => !isSettlementCategory(c, Array.from(settlementSet)));

  for (const cat of cats) {
    const wrap = document.createElement("div");
    wrap.className = "cat-budget-item";
    const label = document.createElement("label");
    label.textContent = cat;
    const input = document.createElement("input");
    input.type = "number";
    input.min = "0";
    input.max = "100000000";
    input.step = "0.01";
    input.placeholder = "0";
    const val = state.draftCategoryBudgets[cat];
    input.value = val > 0 ? String(val) : "";
    input.addEventListener("input", () => {
      const num = Number(input.value);
      if (Number.isFinite(num) && num > 0) {
        state.draftCategoryBudgets[cat] = num;
      } else {
        delete state.draftCategoryBudgets[cat];
      }
    });
    wrap.append(label, input);
    el.categoryBudgetInputs.appendChild(wrap);
  }
}

function openSettingsDialog() {
  showAlert(el.settingsError, "");
  el.settingsDisplayName.value = state.profile.displayName || state.user?.displayName || "";
  el.settingsCurrency.value = state.profile.currency || "INR";
  el.settingsMonthlyBudget.value = state.profile.monthlyBudget > 0 ? String(state.profile.monthlyBudget) : "";
  el.settingsCardStatementDay.value = state.profile.cardStatementDay > 0 ? String(state.profile.cardStatementDay) : "";
  state.draftCustomCategories = [...(state.profile.customCategories || [])];
  state.draftHiddenDefaults = [...(state.profile.hiddenDefaultCategories || [])];
  state.draftSettlementCategories = [...(state.profile.settlementCategories || [])];
  state.draftCategoryBudgets = { ...(state.profile.categoryBudgets || {}) };
  el.newCustomCategoryInput.value = "";
  renderDefaultCategoryToggles();
  renderCustomCategoryTags();
  renderCategoryBudgetInputs();
  el.settingsDialog.showModal();
}

function getScheduledDateForCurrentMonth(dayOfMonth, anchorISO = getTodayLocalISO()) {
  const [year, month] = anchorISO.split("-").map(Number);
  const lastDay = new Date(year, month, 0, 12, 0, 0, 0).getDate();
  const clampedDay = Math.min(Math.max(1, Math.floor(Number(dayOfMonth) || 1)), lastDay);
  return `${year}-${String(month).padStart(2, "0")}-${String(clampedDay).padStart(2, "0")}`;
}

function renderRecurringList() {
  el.recurringList.replaceChildren();
  const templates = state.profile.recurringTemplates || [];
  const currency = state.profile.currency || "INR";
  el.logAllRecurringBtn.disabled = templates.length === 0;

  if (!templates.length) {
    const li = document.createElement("li");
    li.className = "muted small-text";
    li.textContent = "No recurring templates saved yet.";
    el.recurringList.appendChild(li);
    return;
  }

  for (const tpl of templates) {
    const li = document.createElement("li");
    li.className = "recurring-item";
    const info = document.createElement("div");
    const methodText = tpl.paymentMethod === "credit_card" ? "Credit Card" : "Cash / Bank";
    info.innerHTML = "";
    const strong = document.createElement("strong");
    strong.textContent = `${tpl.category} · ${formatCurrency(tpl.amount, currency)}`;
    const meta = document.createElement("div");
    meta.className = "muted small-text";
    meta.textContent = `Day ${tpl.dayOfMonth} · ${methodText}${tpl.note ? ` · ${tpl.note}` : ""}`;
    info.append(strong, meta);

    const actions = document.createElement("div");
    actions.className = "recurring-item__actions";

    const logBtn = document.createElement("button");
    logBtn.type = "button";
    logBtn.className = "btn btn--outline btn--sm";
    logBtn.textContent = "Log for Month";
    logBtn.addEventListener("click", async () => {
      if (!state.user) return;
      logBtn.disabled = true;
      try {
        const scheduledDate = getScheduledDateForCurrentMonth(tpl.dayOfMonth);
        await addExpense(state.user.uid, {
          date: scheduledDate,
          amount: tpl.amount,
          category: tpl.category,
          note: tpl.note || "",
          entryType: tpl.entryType || (isSettlementCategory(tpl.category, state.profile.settlementCategories) ? "transfer" : "expense"),
          paymentMethod: tpl.paymentMethod || "cash_bank"
        });
        if (state.period === "day" && scheduledDate !== (state.filterDate || getTodayLocalISO())) {
          setPeriodMode("month");
        }
        showToast(`Logged ${tpl.category} for ${formatDisplayDate(scheduledDate)}`);
      } catch (err) {
        showAlert(el.recurringError, formatFirebaseError(err));
      } finally {
        logBtn.disabled = false;
      }
    });

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn btn--ghost btn--sm";
    delBtn.textContent = "Delete";
    delBtn.addEventListener("click", async () => {
      if (!state.user) return;
      const next = (state.profile.recurringTemplates || []).filter((t) => t.id !== tpl.id);
      try {
        await saveUserProfile(state.user.uid, {
          ...state.profile,
          recurringTemplates: next
        });
        showToast("Recurring template removed");
      } catch (err) {
        showAlert(el.recurringError, formatFirebaseError(err));
      }
    });

    actions.append(logBtn, delBtn);
    li.append(info, actions);
    el.recurringList.appendChild(li);
  }
}

function openRecurringDialog() {
  showAlert(el.recurringError, "");
  populateCategorySelects();
  renderRecurringList();
  el.recurringDialog.showModal();
}

function cleanupUserSubscriptions() {
  if (state.unsubProfile) {
    state.unsubProfile();
    state.unsubProfile = null;
  }
  if (state.unsubExpenses) {
    state.unsubExpenses();
    state.unsubExpenses = null;
  }
}

async function startExpensesSubscription(uid) {
  if (state.unsubExpenses) {
    state.unsubExpenses();
    state.unsubExpenses = null;
  }
  state.loadingExpenses = true;
  renderDashboard();

  let sinceDate = "";
  if (state.historyWindow === "18m") {
    sinceDate = getLastNMonthsRange(getTodayLocalISO(), 18).start;
  }

  state.unsubExpenses = await subscribeExpenses(
    uid,
    (items) => {
      state.loadingExpenses = false;
      state.expenses = items;
      renderDashboard();
    },
    (err) => {
      state.loadingExpenses = false;
      showToast(formatFirebaseError(err));
      renderDashboard();
    },
    { sinceDate }
  );
}

function revealActiveView() {
  if (!state.authResolved) return;
  if (state.user) {
    el.authView.hidden = true;
    el.appView.hidden = false;
    if (el.fabAddExpense) el.fabAddExpense.hidden = false;
    if (new URLSearchParams(window.location.search).get("quick") === "1" && el.quickAddInput) {
      el.quickAddInput.focus();
    }
  } else {
    el.appView.hidden = true;
    el.authView.hidden = false;
    if (el.fabAddExpense) el.fabAddExpense.hidden = true;
  }
}

function updateUserBadge(displayName, email) {
  const name = String(displayName || "").trim();
  const mail = String(email || "").trim();
  const source = name || mail || "User";
  const initialMatch = source.match(/[A-Za-z0-9]/);
  const initial = (initialMatch ? initialMatch[0] : source.charAt(0)).toUpperCase();
  const fullLabel = name ? (mail ? `${name} (${mail})` : name) : mail || "Signed in";
  el.userBadge.textContent = initial;
  el.userBadge.title = fullLabel;
  el.userBadge.setAttribute("aria-label", `Account menu for ${fullLabel}`);
  if (el.userMenuIdentity) {
    el.userMenuIdentity.textContent = fullLabel;
  }
}

async function handleUserSignedIn(user) {
  window.localStorage.setItem(HAS_SESSION_HINT_KEY, "1");
  state.user = user;
  state.authResolved = true;
  state.loadingExpenses = true;
  state.profile = {
    displayName: user.displayName || "",
    currency: "INR",
    customCategories: [],
    hiddenDefaultCategories: [],
    settlementCategories: [],
    monthlyBudget: 0,
    categoryBudgets: {},
    cardStatementDay: 0,
    recurringTemplates: []
  };

  const todayISO = getTodayLocalISO();
  setEntryDate(todayISO);
  const savedMethod = window.localStorage.getItem(LAST_METHOD_STORAGE_KEY);
  if (savedMethod === "credit_card" || savedMethod === "cash_bank") {
    setEntryMethod(savedMethod, false);
  }
  el.filterDate.value = todayISO;
  el.filterStartDate.value = getMonthRange(todayISO).start;
  el.filterEndDate.value = todayISO;
  state.filterDate = todayISO;
  state.filterStartDate = el.filterStartDate.value;
  state.filterEndDate = todayISO;

  updateUserBadge(user.displayName, user.email);
  updateCurrencyIndicators();
  populateCategorySelects();
  renderDashboard();
  revealActiveView();

  cleanupUserSubscriptions();

  try {
    state.unsubProfile = await subscribeUserProfile(
      user.uid,
      (profileData) => {
        if (profileData) {
          state.profile = {
            displayName: profileData.displayName || user.displayName || "",
            currency: profileData.currency || "INR",
            customCategories: Array.isArray(profileData.customCategories)
              ? profileData.customCategories
              : [],
            hiddenDefaultCategories: Array.isArray(profileData.hiddenDefaultCategories)
              ? profileData.hiddenDefaultCategories
              : [],
            settlementCategories: Array.isArray(profileData.settlementCategories)
              ? profileData.settlementCategories
              : [],
            monthlyBudget: Number(profileData.monthlyBudget) || 0,
            categoryBudgets:
              profileData.categoryBudgets && typeof profileData.categoryBudgets === "object"
                ? profileData.categoryBudgets
                : {},
            cardStatementDay: Number(profileData.cardStatementDay) || 0,
            recurringTemplates: Array.isArray(profileData.recurringTemplates)
              ? profileData.recurringTemplates
              : []
          };
          updateUserBadge(state.profile.displayName, user.email);
          updateCurrencyIndicators();
          populateCategorySelects();
          renderDashboard();
        } else {
          // Ensure first-time profile document exists
          saveUserProfile(user.uid, {
            displayName: user.displayName || "",
            currency: "INR",
            customCategories: []
          }).catch(() => {});
        }
      },
      (err) => {
        showToast(formatFirebaseError(err));
      }
    );

    await startExpensesSubscription(user.uid);
    prewarmFirebaseAI();
  } catch (err) {
    state.loadingExpenses = false;
    showToast(formatFirebaseError(err));
    renderDashboard();
  }
}

function handleUserSignedOut() {
  window.localStorage.removeItem(HAS_SESSION_HINT_KEY);
  cleanupUserSubscriptions();
  state.user = null;
  state.authResolved = true;
  state.expenses = [];
  state.loadingExpenses = false;
  showAlert(el.authError, "");
  showAlert(el.authInfo, "");
  revealActiveView();
}

function switchAuthTab(tab) {
  const isSignIn = tab === "signin";
  el.tabSignIn.classList.toggle("is-active", isSignIn);
  el.tabSignUp.classList.toggle("is-active", !isSignIn);
  el.tabSignIn.setAttribute("aria-selected", String(isSignIn));
  el.tabSignUp.setAttribute("aria-selected", String(!isSignIn));
  el.signInForm.hidden = !isSignIn;
  el.signUpForm.hidden = isSignIn;
  showAlert(el.authError, "");
  showAlert(el.authInfo, "");
}

function bindEvents() {
  el.tabSignIn.addEventListener("click", () => switchAuthTab("signin"));
  el.tabSignUp.addEventListener("click", () => switchAuthTab("signup"));

  if (el.googleSignInBtn) {
    el.googleSignInBtn.addEventListener("click", async () => {
      showAlert(el.authError, "");
      showAlert(el.authInfo, "");
      if (!isFirebaseConfigured()) {
        showAlert(el.authError, "Configure js/firebase-config.js before signing in.");
        return;
      }
      el.googleSignInBtn.disabled = true;
      try {
        await signInWithGoogle();
      } catch (err) {
        if (state.user) {
          showToast(formatFirebaseError(err));
        } else {
          showAlert(el.authError, formatFirebaseError(err));
        }
      } finally {
        el.googleSignInBtn.disabled = false;
      }
    });
  }

  el.signInForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    showAlert(el.authError, "");
    showAlert(el.authInfo, "");
    if (!isFirebaseConfigured()) {
      showAlert(el.authError, "Configure js/firebase-config.js before signing in.");
      return;
    }
    const email = el.signInEmail.value.trim();
    const password = el.signInPassword.value;
    if (!email || !password) {
      showAlert(el.authError, "Please enter both email and password.");
      return;
    }
    el.signInSubmitBtn.disabled = true;
    try {
      await signInWithEmail({ email, password });
      el.signInForm.reset();
    } catch (err) {
      if (state.user) {
        showToast(formatFirebaseError(err));
      } else {
        showAlert(el.authError, formatFirebaseError(err));
      }
    } finally {
      el.signInSubmitBtn.disabled = false;
    }
  });

  el.signUpForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    showAlert(el.authError, "");
    showAlert(el.authInfo, "");
    if (!isFirebaseConfigured()) {
      showAlert(el.authError, "Configure js/firebase-config.js before creating an account.");
      return;
    }
    const displayName = el.signUpName.value.trim();
    const email = el.signUpEmail.value.trim();
    const password = el.signUpPassword.value;
    const currency = el.signUpCurrency.value;
    if (!displayName) {
      showAlert(el.authError, "Please enter your display name.");
      return;
    }
    if (!email || password.length < 6) {
      showAlert(el.authError, "Enter a valid email and a password of at least 6 characters.");
      return;
    }
    el.signUpSubmitBtn.disabled = true;
    try {
      await signUpWithEmail({ email, password, displayName, currency });
      el.signUpForm.reset();
    } catch (err) {
      if (state.user) {
        showToast(formatFirebaseError(err));
      } else {
        showAlert(el.authError, formatFirebaseError(err));
      }
    } finally {
      el.signUpSubmitBtn.disabled = false;
    }
  });

  el.openResetDialogBtn.addEventListener("click", () => {
    showAlert(el.resetError, "");
    el.resetEmailInput.value = el.signInEmail.value.trim();
    el.resetPasswordDialog.showModal();
  });

  el.resetPasswordForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    showAlert(el.resetError, "");
    if (!isFirebaseConfigured()) {
      showAlert(el.resetError, "Configure js/firebase-config.js first.");
      return;
    }
    const email = el.resetEmailInput.value.trim();
    if (!email) {
      showAlert(el.resetError, "Please enter your email address.");
      return;
    }
    el.sendResetBtn.disabled = true;
    try {
      await sendPasswordReset(email);
      el.resetPasswordDialog.close();
      showAlert(el.authInfo, `Password reset link sent to ${email}.`);
    } catch (err) {
      showAlert(el.resetError, formatFirebaseError(err));
    } finally {
      el.sendResetBtn.disabled = false;
    }
  });

  const closeUserMenu = () => {
    if (!el.userMenu || el.userMenu.hidden) return;
    el.userMenu.hidden = true;
    el.userBadge.setAttribute("aria-expanded", "false");
  };

  el.userBadge.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!el.userMenu) return;
    const willOpen = el.userMenu.hidden;
    el.userMenu.hidden = !willOpen;
    el.userBadge.setAttribute("aria-expanded", String(willOpen));
  });

  document.addEventListener("click", (e) => {
    if (!el.userMenu || el.userMenu.hidden) return;
    if (!el.userMenu.contains(e.target) && e.target !== el.userBadge) {
      closeUserMenu();
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeUserMenu();
  });

  el.signOutBtn.addEventListener("click", async () => {
    closeUserMenu();
    try {
      await signOutUser();
      showToast("Signed out");
    } catch (err) {
      showToast(formatFirebaseError(err));
    }
  });

  el.themeToggleBtn.addEventListener("click", toggleTheme);
  el.settingsBtn.addEventListener("click", openSettingsDialog);

  el.resetDateTodayBtn.addEventListener("click", () => {
    setEntryDate(getTodayLocalISO());
  });

  for (const btn of el.entryDateButtons) {
    btn.addEventListener("click", () => {
      setEntryDate(btn.dataset.entryDate === "yesterday" ? getOffsetLocalISO(-1) : getTodayLocalISO());
    });
  }

  el.expenseDate.addEventListener("change", syncEntryDatePills);

  for (const btn of el.amountNudgeButtons) {
    btn.addEventListener("click", () => {
      const current = evaluateAmountExpression(el.expenseAmount.value) || 0;
      const added = current + Number(btn.dataset.amountNudge);
      el.expenseAmount.value = String(Math.round(added * 100) / 100);
    });
  }

  if (el.clearAmountBtn) {
    el.clearAmountBtn.addEventListener("click", () => {
      el.expenseAmount.value = "";
      el.expenseAmount.focus();
    });
  }

  el.expenseAmount.addEventListener("blur", () => {
    const evaluated = evaluateAmountExpression(el.expenseAmount.value);
    if (evaluated !== null) {
      el.expenseAmount.value = String(evaluated);
    }
  });

  for (const btn of el.entryMethodButtons) {
    btn.addEventListener("click", () => setEntryMethod(btn.dataset.entryMethod, true));
  }

  if (el.quickAddInput) {
    el.quickAddInput.addEventListener("input", () => {
      applyQuickParse(el.quickAddInput.value);
    });
    el.quickAddInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        applyQuickParse(el.quickAddInput.value);
        el.expenseForm.requestSubmit();
      }
    });
  }

  let activeCapture = null;
  let activeRecognition = null;

  const resetVoiceButton = () => {
    if (!el.quickVoiceBtn) return;
    el.quickVoiceBtn.disabled = false;
    el.quickVoiceBtn.classList.remove("is-listening");
    if (el.quickVoiceLabel) el.quickVoiceLabel.textContent = "Speak";
  };

  if (el.quickClearBtn) {
    el.quickClearBtn.addEventListener("click", () => {
      if (activeCapture) {
        activeCapture.cancel();
        activeCapture = null;
      }
      if (activeRecognition) {
        try {
          activeRecognition.abort();
        } catch {
          activeRecognition.stop();
        }
        activeRecognition = null;
      }
      resetVoiceButton();
      if (el.quickAddInput) {
        el.quickAddInput.value = "";
        el.quickAddInput.blur();
      }
      showAlert(el.quickParseStatus, "");
      showAlert(el.expenseFormError, "");
      el.expenseAmount.value = "";
      el.expenseNote.value = "";
      setEntryDate(getTodayLocalISO());
      const categories = getAllCategories();
      if (categories.length > 0) {
        selectEntryCategory(categories[0]);
      }
      const savedMethod = window.localStorage.getItem(LAST_METHOD_STORAGE_KEY);
      setEntryMethod(savedMethod === "credit_card" ? "credit_card" : "cash_bank", false);
      showToast("Form cleared");
    });
  }

  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  const canUseAiVoice = isAudioRecordingSupported() && isFirebaseConfigured();

  if ((canUseAiVoice || SpeechRec) && el.quickVoiceBtn) {
    el.quickVoiceBtn.hidden = false;

    const processAudioBlob = async (blob, mimeType) => {
      if (!blob || blob.size < 100) {
        showAlert(el.quickParseStatus, "");
        showToast("No audio captured — hold or speak clearly before tapping Stop");
        resetVoiceButton();
        return;
      }
      el.quickVoiceBtn.disabled = true;
      el.quickVoiceBtn.classList.remove("is-listening");
      if (el.quickVoiceLabel) el.quickVoiceLabel.textContent = "Analyzing…";
      el.quickParseStatus.classList.add("is-working");
      el.quickParseStatus.classList.remove("is-error");
      showAlert(el.quickParseStatus, "Analyzing voice with Firebase AI…");
      try {
        const base64 = await blobToBase64(blob);
        const categories = getAllCategories();
        const todayISO = getTodayLocalISO();
        const aiResult = await extractExpenseWithFirebaseAI({
          audioBase64: base64,
          audioMimeType: mimeType,
          categories,
          todayISO,
          settlementCategories: state.profile.settlementCategories,
          currency: state.profile.currency || "INR"
        });
        if (aiResult.transcript && el.quickAddInput) {
          el.quickAddInput.value = aiResult.transcript;
        }
        // Merge with local NLP parser if Gemini left amount/note/category incomplete
        if (aiResult.transcript) {
          const nlpFallback = parseQuickExpenseInput(aiResult.transcript, {
            categories,
            todayISO,
            settlementCategories: state.profile.settlementCategories
          });
          if (aiResult.amount === null && nlpFallback.amount !== null) {
            aiResult.amount = nlpFallback.amount;
          }
          if ((!aiResult.category || aiResult.category === "Other") && nlpFallback.category) {
            aiResult.category = nlpFallback.category;
          }
          if (!aiResult.note && nlpFallback.note) {
            aiResult.note = nlpFallback.note;
          }
          if (!aiResult.paymentMethod && nlpFallback.paymentMethod) {
            aiResult.paymentMethod = nlpFallback.paymentMethod;
          }
        }
        if (aiResult.amount === null && !aiResult.transcript && !aiResult.note) {
          showAlert(el.quickParseStatus, "");
          showToast("Could not hear an expense clearly — please speak again");
          return;
        }
        applyParsedFields(aiResult, "Firebase AI");
        if (el.quickAddInput) el.quickAddInput.blur();
      } catch (err) {
        const msg = err && err.message ? err.message : "Firebase AI voice failed";
        showAlert(el.quickParseStatus, "");
        showToast(
          msg.includes("403") || msg.includes("API") || msg.includes("PERMISSION")
            ? "Enable Firebase AI Logic in Console to use AI voice"
            : `Voice analysis failed: ${msg}`
        );
      } finally {
        resetVoiceButton();
      }
    };

    const startAudioCaptureFallback = async () => {
      try {
        activeCapture = await startVoiceCapture({
          maxDurationMs: 15000,
          onAutoStop: async () => {
            if (!activeCapture) return;
            const cap = activeCapture;
            activeCapture = null;
            const { blob, mimeType } = await cap.stop();
            await processAudioBlob(blob, mimeType);
          }
        });
        el.quickVoiceBtn.classList.add("is-listening");
        if (el.quickVoiceLabel) el.quickVoiceLabel.textContent = "Stop";
        el.quickParseStatus.classList.add("is-working");
        el.quickParseStatus.classList.remove("is-error");
        showAlert(el.quickParseStatus, "Listening… tap Stop when done");
      } catch {
        activeCapture = null;
        resetVoiceButton();
        showToast("Microphone permission denied or unavailable");
      }
    };

    const refineTranscriptWithAiText = async (transcript) => {
      el.quickVoiceBtn.disabled = true;
      if (el.quickVoiceLabel) el.quickVoiceLabel.textContent = "Refining…";
      el.quickParseStatus.classList.add("is-working");
      el.quickParseStatus.classList.remove("is-error");
      showAlert(el.quickParseStatus, "Refining with Firebase AI…");
      try {
        const categories = getAllCategories();
        const todayISO = getTodayLocalISO();
        const aiResult = await extractExpenseWithFirebaseAI({
          text: transcript,
          categories,
          todayISO,
          settlementCategories: state.profile.settlementCategories,
          currency: state.profile.currency || "INR"
        });
        applyParsedFields(aiResult, "Firebase AI");
      } catch {
        // Re-apply local quick-parse result in green if AI refinement is unavailable
        applyQuickParse(transcript);
      } finally {
        resetVoiceButton();
        if (el.quickAddInput) el.quickAddInput.blur();
      }
    };

    el.quickVoiceBtn.addEventListener("click", async () => {
      if (activeCapture) {
        const cap = activeCapture;
        activeCapture = null;
        const { blob, mimeType } = await cap.stop();
        await processAudioBlob(blob, mimeType);
        return;
      }
      if (activeRecognition) {
        activeRecognition.stop();
        return;
      }

      prewarmFirebaseAI();

      if (SpeechRec) {
        const recognition = new SpeechRec();
        activeRecognition = recognition;
        recognition.lang = navigator.language || "en-IN";
        recognition.interimResults = true;
        recognition.continuous = false;
        recognition.maxAlternatives = 1;
        let lastTranscript = "";
        let shouldFallbackAudio = false;

        el.quickVoiceBtn.classList.add("is-listening");
        if (el.quickVoiceLabel) el.quickVoiceLabel.textContent = "Stop";
        el.quickParseStatus.classList.add("is-working");
        el.quickParseStatus.classList.remove("is-error");
        showAlert(el.quickParseStatus, "Listening… speak naturally");

        recognition.onresult = (event) => {
          lastTranscript = Array.from(event.results)
            .map((res) => res[0].transcript)
            .join(" ")
            .trim();
          if (el.quickAddInput) {
            el.quickAddInput.value = lastTranscript;
            applyQuickParse(lastTranscript);
          }
        };
        recognition.onerror = (event) => {
          const code = event && event.error ? String(event.error) : "";
          if (
            canUseAiVoice &&
            !lastTranscript &&
            (code === "network" || code === "service-not-allowed" || code === "audio-capture")
          ) {
            shouldFallbackAudio = true;
          } else if (code !== "aborted" && code !== "no-speech") {
            showToast("Voice capture unavailable — type directly in Quick Add");
          }
        };
        recognition.onend = async () => {
          activeRecognition = null;
          resetVoiceButton();
          if (el.quickAddInput) el.quickAddInput.blur();

          if (shouldFallbackAudio) {
            await startAudioCaptureFallback();
            return;
          }
          if (!lastTranscript) {
            showAlert(el.quickParseStatus, "");
            return;
          }
          const localParsed = parseQuickExpenseInput(lastTranscript, {
            categories: getAllCategories(),
            todayISO: getTodayLocalISO(),
            settlementCategories: state.profile.settlementCategories
          });
          if ((localParsed.amount === null || !localParsed.category) && isFirebaseConfigured()) {
            await refineTranscriptWithAiText(lastTranscript);
          }
        };
        recognition.start();
        return;
      }

      if (canUseAiVoice) {
        await startAudioCaptureFallback();
      }
    });
  }

  if (el.fabAddExpense) {
    el.fabAddExpense.addEventListener("click", () => {
      const card = document.querySelector(".entry-card");
      if (card) card.scrollIntoView({ behavior: "smooth", block: "start" });
      window.setTimeout(() => {
        if (el.quickAddInput) el.quickAddInput.focus();
        else el.expenseAmount.focus();
      }, 150);
    });
  }

  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = e.target && e.target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (document.querySelector("dialog[open]") || !state.user) return;
    if (e.key === "n" || e.key === "/") {
      e.preventDefault();
      if (el.quickAddInput) el.quickAddInput.focus();
      else el.expenseAmount.focus();
    }
  });

  el.expenseCategory.addEventListener("change", () => {
    el.expenseIsSettlement.checked = isSettlementCategory(
      el.expenseCategory.value,
      state.profile.settlementCategories
    );
  });

  el.editExpenseCategory.addEventListener("change", () => {
    el.editExpenseIsSettlement.checked = isSettlementCategory(
      el.editExpenseCategory.value,
      state.profile.settlementCategories
    );
  });

  el.openBudgetSettingsBtn.addEventListener("click", openSettingsDialog);
  el.openRecurringBtn.addEventListener("click", openRecurringDialog);

  el.quickPayCardBillBtn.addEventListener("click", () => {
    const amount = Number(el.quickPayCardBillBtn.dataset.amount) || 0;
    selectEntryCategory("Credit Card Bills");
    setEntryMethod("cash_bank", false);
    el.expenseIsSettlement.checked = true;
    setEntryDate(getTodayLocalISO());
    el.expenseAmount.value = amount > 0 ? amount.toFixed(2) : "";
    el.expenseNote.value = "Credit card bill payment";
    el.expenseAmount.focus();
  });

  el.expenseForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    showAlert(el.expenseFormError, "");
    if (!state.user) return;

    const date = el.expenseDate.value;
    const amount = evaluateAmountExpression(el.expenseAmount.value) ?? Number(el.expenseAmount.value);
    const category = el.expenseCategory.value;
    const paymentMethod = el.expensePaymentMethod.value || "cash_bank";
    const entryType = el.expenseIsSettlement.checked ? "transfer" : "expense";
    const note = el.expenseNote.value.trim();

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      showAlert(el.expenseFormError, "Please select a valid date.");
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000) {
      showAlert(el.expenseFormError, "Enter a valid amount greater than 0.");
      return;
    }
    if (!category) {
      showAlert(el.expenseFormError, "Please select a category.");
      return;
    }

    el.saveExpenseBtn.disabled = true;
    try {
      await addExpense(state.user.uid, {
        date,
        amount,
        category,
        note,
        entryType,
        paymentMethod
      });
      if (el.quickAddInput) el.quickAddInput.value = "";
      showAlert(el.quickParseStatus, "");
      el.expenseAmount.value = "";
      el.expenseNote.value = "";
      setEntryDate(getTodayLocalISO());
      el.expenseIsSettlement.checked = isSettlementCategory(
        el.expenseCategory.value,
        state.profile.settlementCategories
      );
      if (window.matchMedia("(pointer: fine)").matches && el.quickAddInput) {
        el.quickAddInput.focus();
      }
      showToast(
        entryType === "transfer"
          ? `Saved ${category} settlement (excluded from spend totals)`
          : `Saved ${category} expense for ${formatDisplayDate(date)}`
      );
    } catch (err) {
      showAlert(el.expenseFormError, formatFirebaseError(err));
    } finally {
      el.saveExpenseBtn.disabled = false;
    }
  });

  for (const btn of el.periodButtons) {
    btn.addEventListener("click", () => setPeriodMode(btn.dataset.period));
  }

  const handleFilterDateUpdate = () => {
    const nextDate = el.filterDate.value || getTodayLocalISO();
    if (nextDate === state.filterDate && state.period === "day") return;
    state.filterDate = nextDate;
    state.visibleLimit = 25;
    renderDashboard();
  };
  el.filterDate.addEventListener("input", handleFilterDateUpdate);
  el.filterDate.addEventListener("change", handleFilterDateUpdate);

  const handleRangeStartUpdate = () => {
    const nextStart = el.filterStartDate.value || getTodayLocalISO();
    if (nextStart === state.filterStartDate) return;
    state.filterStartDate = nextStart;
    state.visibleLimit = 25;
    renderDashboard();
  };
  el.filterStartDate.addEventListener("input", handleRangeStartUpdate);
  el.filterStartDate.addEventListener("change", handleRangeStartUpdate);

  const handleRangeEndUpdate = () => {
    const nextEnd = el.filterEndDate.value || getTodayLocalISO();
    if (nextEnd === state.filterEndDate) return;
    state.filterEndDate = nextEnd;
    state.visibleLimit = 25;
    renderDashboard();
  };
  el.filterEndDate.addEventListener("input", handleRangeEndUpdate);
  el.filterEndDate.addEventListener("change", handleRangeEndUpdate);

  el.filterCategory.addEventListener("change", () => {
    state.filterCategory = el.filterCategory.value || "ALL";
    state.visibleLimit = 25;
    renderDashboard();
  });

  el.filterPaymentMethod.addEventListener("change", () => {
    state.filterPaymentMethod = el.filterPaymentMethod.value || "ALL";
    state.visibleLimit = 25;
    renderDashboard();
  });

  el.filterSearch.addEventListener("input", () => {
    state.filterSearch = el.filterSearch.value || "";
    state.visibleLimit = 25;
    renderDashboard();
  });

  el.historyWindowSelect.addEventListener("change", () => {
    state.historyWindow = el.historyWindowSelect.value || "18m";
    if (state.user) {
      startExpensesSubscription(state.user.uid).catch((err) => showToast(formatFirebaseError(err)));
    }
  });

  const toggleSort = (col) => {
    if (state.sortBy === col) {
      state.sortDir = state.sortDir === "desc" ? "asc" : "desc";
    } else {
      state.sortBy = col;
      state.sortDir = "desc";
    }
    renderDashboard();
  };
  el.sortDateBtn.addEventListener("click", () => toggleSort("date"));
  el.sortAmountBtn.addEventListener("click", () => toggleSort("amount"));

  el.loadMoreBtn.addEventListener("click", () => {
    state.visibleLimit += 25;
    renderDashboard();
  });

  for (const btn of el.granularityButtons) {
    btn.addEventListener("click", () => setTrendGranularity(btn.dataset.granularity));
  }

  for (const btn of el.chartTypeButtons) {
    btn.addEventListener("click", () => setTrendChartType(btn.dataset.chartType));
  }

  el.exportCsvBtn.addEventListener("click", () => {
    const activeRange = getActiveDateRange();
    const filtered = filterExpenses(state.expenses, {
      startDate: activeRange.startDate,
      endDate: activeRange.endDate,
      category: state.filterCategory,
      paymentMethod: state.filterPaymentMethod,
      searchQuery: state.filterSearch,
      sortBy: state.sortBy,
      sortDir: state.sortDir
    });
    if (!filtered.length) {
      showToast("No expenses in the current view to export.");
      return;
    }
    const csv = expensesToCsv(filtered, state.profile.currency || "INR");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `expenses-${activeRange.startDate}-to-${activeRange.endDate}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showToast("CSV exported");
  });

  el.importCsvBtn.addEventListener("click", () => {
    el.importCsvInput.value = "";
    el.importCsvInput.click();
  });

  el.importCsvInput.addEventListener("change", async () => {
    const file = el.importCsvInput.files && el.importCsvInput.files[0];
    if (!file) return;
    const text = await file.text();
    const { rows, errors } = parseCsvExpenses(text);
    state.pendingCsvRows = rows;
    el.importCsvSummary.textContent = `Found ${rows.length} valid row${rows.length === 1 ? "" : "s"} in ${file.name}.`;
    showAlert(el.importCsvErrors, errors.length ? errors.slice(0, 5).join(" ") : "");
    el.importCsvPreviewBody.replaceChildren();
    el.importCsvPreviewWrap.hidden = rows.length === 0;
    el.confirmImportCsvBtn.disabled = rows.length === 0;
    el.confirmImportCsvBtn.textContent = `Import ${rows.length} Row${rows.length === 1 ? "" : "s"}`;

    const currency = state.profile.currency || "INR";
    for (const r of rows.slice(0, 10)) {
      const tr = document.createElement("tr");
      const c1 = document.createElement("td");
      c1.textContent = r.date;
      const c2 = document.createElement("td");
      c2.textContent = r.category;
      const c3 = document.createElement("td");
      c3.textContent = r.entryType === "transfer" ? "Settlement" : "Expense";
      const c4 = document.createElement("td");
      c4.className = "num-col";
      c4.textContent = formatCurrency(r.amount, currency);
      const c5 = document.createElement("td");
      c5.textContent = r.note || "—";
      tr.append(c1, c2, c3, c4, c5);
      el.importCsvPreviewBody.appendChild(tr);
    }
    el.importCsvDialog.showModal();
  });

  el.confirmImportCsvBtn.addEventListener("click", async () => {
    if (!state.user || !state.pendingCsvRows.length) return;
    el.confirmImportCsvBtn.disabled = true;
    try {
      const count = await importExpensesBatch(state.user.uid, state.pendingCsvRows);
      state.pendingCsvRows = [];
      el.importCsvDialog.close();
      showToast(`Imported ${count} expense${count === 1 ? "" : "s"}`);
    } catch (err) {
      showAlert(el.importCsvErrors, formatFirebaseError(err));
    } finally {
      el.confirmImportCsvBtn.disabled = false;
    }
  });

  el.recurringAddForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    showAlert(el.recurringError, "");
    if (!state.user) return;
    const category = el.recurringCategory.value;
    const amount = Number(el.recurringAmount.value);
    const paymentMethod = el.recurringMethod.value || "cash_bank";
    const dayOfMonth = Math.min(31, Math.max(1, Math.floor(Number(el.recurringDay.value) || 1)));
    const note = el.recurringNote.value.trim();
    if (!category || !Number.isFinite(amount) || amount <= 0) {
      showAlert(el.recurringError, "Select a category and enter a valid amount.");
      return;
    }
    const existing = state.profile.recurringTemplates || [];
    if (existing.length >= 20) {
      showAlert(el.recurringError, "Maximum of 20 recurring templates allowed.");
      return;
    }
    const next = [
      ...existing,
      {
        id: Math.random().toString(36).slice(2, 10),
        category,
        amount: Math.round(amount * 100) / 100,
        paymentMethod,
        entryType: isSettlementCategory(category, state.profile.settlementCategories) ? "transfer" : "expense",
        note,
        dayOfMonth
      }
    ];
    try {
      await saveUserProfile(state.user.uid, { ...state.profile, recurringTemplates: next });
      el.recurringAmount.value = "";
      el.recurringNote.value = "";
      renderRecurringList();
      showToast("Recurring template saved");
    } catch (err) {
      showAlert(el.recurringError, formatFirebaseError(err));
    }
  });

  el.logAllRecurringBtn.addEventListener("click", async () => {
    if (!state.user) return;
    const templates = state.profile.recurringTemplates || [];
    if (!templates.length) return;
    el.logAllRecurringBtn.disabled = true;
    try {
      const todayISO = getTodayLocalISO();
      const items = templates.map((tpl) => ({
        date: getScheduledDateForCurrentMonth(tpl.dayOfMonth, todayISO),
        amount: tpl.amount,
        category: tpl.category,
        note: tpl.note || "",
        entryType: tpl.entryType || "expense",
        paymentMethod: tpl.paymentMethod || "cash_bank"
      }));
      const count = await importExpensesBatch(state.user.uid, items);
      el.recurringDialog.close();
      if (state.period === "day") {
        setPeriodMode("month");
      }
      showToast(`Logged ${count} recurring bill${count === 1 ? "" : "s"} for this month`);
    } catch (err) {
      showAlert(el.recurringError, formatFirebaseError(err));
    } finally {
      el.logAllRecurringBtn.disabled = false;
    }
  });

  el.editExpenseForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    showAlert(el.editExpenseError, "");
    if (!state.user) return;

    const id = el.editExpenseId.value;
    const date = el.editExpenseDate.value;
    const amount = Number(el.editExpenseAmount.value);
    const category = el.editExpenseCategory.value;
    const paymentMethod = el.editExpensePaymentMethod.value || "cash_bank";
    const entryType = el.editExpenseIsSettlement.checked ? "transfer" : "expense";
    const note = el.editExpenseNote.value.trim();

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      showAlert(el.editExpenseError, "Please select a valid date.");
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000) {
      showAlert(el.editExpenseError, "Enter a valid amount greater than 0.");
      return;
    }
    if (!category || !category.trim()) {
      showAlert(el.editExpenseError, "Please select a category.");
      return;
    }

    el.editSaveBtn.disabled = true;
    try {
      await updateExpense(state.user.uid, id, {
        date,
        amount,
        category,
        note,
        entryType,
        paymentMethod
      });
      el.editExpenseDialog.close();
      showToast("Expense updated");
    } catch (err) {
      showAlert(el.editExpenseError, formatFirebaseError(err));
    } finally {
      el.editSaveBtn.disabled = false;
    }
  });

  el.confirmDeleteBtn.addEventListener("click", async () => {
    if (!state.user || !state.pendingDeleteId) return;
    el.confirmDeleteBtn.disabled = true;
    try {
      await deleteExpense(state.user.uid, state.pendingDeleteId);
      state.pendingDeleteId = null;
      el.deleteConfirmDialog.close();
      showToast("Expense deleted");
    } catch (err) {
      showToast(formatFirebaseError(err));
    } finally {
      el.confirmDeleteBtn.disabled = false;
    }
  });

  el.addCustomCategoryBtn.addEventListener("click", () => {
    showAlert(el.settingsError, "");
    const raw = el.newCustomCategoryInput.value.trim();
    if (!raw) return;
    if (raw.length > 32) {
      showAlert(el.settingsError, "Category name must be 32 characters or fewer.");
      return;
    }
    const existing = new Set([
      ...DEFAULT_CATEGORIES.map((c) => c.toLowerCase()),
      ...state.draftCustomCategories.map((c) => c.toLowerCase())
    ]);
    if (existing.has(raw.toLowerCase())) {
      showAlert(el.settingsError, "That category already exists.");
      return;
    }
    if (state.draftCustomCategories.length >= 20) {
      showAlert(el.settingsError, "Maximum of 20 custom categories allowed.");
      return;
    }
    state.draftCustomCategories.push(raw);
    el.newCustomCategoryInput.value = "";
    renderCustomCategoryTags();
    renderCategoryBudgetInputs();
  });

  el.settingsForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    showAlert(el.settingsError, "");
    if (!state.user) return;
    const displayName = el.settingsDisplayName.value.trim();
    if (!displayName) {
      showAlert(el.settingsError, "Display name cannot be empty.");
      return;
    }
    const monthlyBudget = Number(el.settingsMonthlyBudget.value) || 0;
    const cardStatementDay = Number(el.settingsCardStatementDay.value) || 0;
    if (monthlyBudget < 0 || monthlyBudget > 100000000) {
      showAlert(el.settingsError, "Monthly budget must be between 0 and 100,000,000.");
      return;
    }
    if (cardStatementDay < 0 || cardStatementDay > 31) {
      showAlert(el.settingsError, "Statement closing day must be 0 (calendar month) or 1–31.");
      return;
    }
    el.saveSettingsBtn.disabled = true;
    try {
      await saveUserProfile(state.user.uid, {
        displayName,
        currency: el.settingsCurrency.value,
        customCategories: state.draftCustomCategories,
        hiddenDefaultCategories: state.draftHiddenDefaults,
        settlementCategories: state.draftSettlementCategories,
        monthlyBudget,
        categoryBudgets: state.draftCategoryBudgets,
        cardStatementDay,
        recurringTemplates: state.profile.recurringTemplates || []
      });
      el.settingsDialog.close();
      showToast("Settings saved");
    } catch (err) {
      showAlert(el.settingsError, formatFirebaseError(err));
    } finally {
      el.saveSettingsBtn.disabled = false;
    }
  });

  document.querySelectorAll("[data-close-dialog]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const dialog = document.getElementById(btn.dataset.closeDialog);
      if (dialog && dialog.open) dialog.close();
    });
  });

  const handleInstallClick = async () => {
    if (!state.deferredInstallPrompt) return;
    state.deferredInstallPrompt.prompt();
    const choice = await state.deferredInstallPrompt.userChoice;
    state.deferredInstallPrompt = null;
    el.installAppBtn.hidden = true;
    el.authInstallBtn.hidden = true;
    if (choice && choice.outcome === "accepted") {
      showToast("Installing Expense Tracker…");
    }
  };

  if (el.installAppBtn) el.installAppBtn.addEventListener("click", handleInstallClick);
  if (el.authInstallBtn) el.authInstallBtn.addEventListener("click", handleInstallClick);

  if (el.dismissIosTipBtn) {
    el.dismissIosTipBtn.addEventListener("click", () => {
      el.iosInstallTip.hidden = true;
      window.localStorage.setItem(IOS_TIP_DISMISSED_KEY, "1");
    });
  }
}

function setupPwaSupport() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js", { scope: "./" }).catch(() => {});
  }

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
    if (el.installAppBtn) el.installAppBtn.hidden = false;
    if (el.authInstallBtn) el.authInstallBtn.hidden = false;
  });

  window.addEventListener("appinstalled", () => {
    state.deferredInstallPrompt = null;
    if (el.installAppBtn) el.installAppBtn.hidden = true;
    if (el.authInstallBtn) el.authInstallBtn.hidden = true;
    if (el.iosInstallTip) el.iosInstallTip.hidden = true;
    showToast("Expense Tracker installed on your device");
  });

  const isIos = /iphone|ipad|ipod/i.test(window.navigator.userAgent);
  const isStandalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true;
  const dismissed = window.localStorage.getItem(IOS_TIP_DISMISSED_KEY) === "1";

  if (isIos && !isStandalone && !dismissed && el.iosInstallTip) {
    el.iosInstallTip.hidden = false;
  }
}

async function init() {
  applySavedTheme();
  setupPwaSupport();
  const todayISO = getTodayLocalISO();
  setEntryDate(todayISO);
  const savedMethod = window.localStorage.getItem(LAST_METHOD_STORAGE_KEY);
  if (savedMethod === "credit_card" || savedMethod === "cash_bank") {
    setEntryMethod(savedMethod, false);
  }
  el.filterDate.value = todayISO;
  el.filterStartDate.value = getMonthRange(todayISO).start;
  el.filterEndDate.value = todayISO;
  populateCategorySelects();
  bindEvents();

  // Show the expected view immediately on launch instead of a blank screen
  if (isFirebaseConfigured() && window.localStorage.getItem(HAS_SESSION_HINT_KEY) === "1") {
    el.authView.hidden = true;
    el.appView.hidden = false;
    el.expenseLoadingState.hidden = false;
  } else {
    el.appView.hidden = true;
    el.authView.hidden = false;
  }

  if (!isFirebaseConfigured()) {
    el.setupBanner.hidden = false;
    state.authResolved = true;
    revealActiveView();
    showAlert(
      el.authInfo,
      "Firebase config is not set yet. Add your project credentials in js/firebase-config.js to enable login and cloud sync."
    );
    return;
  }

  el.setupBanner.hidden = true;
  try {
    await subscribeAuthState((user) => {
      if (user) {
        handleUserSignedIn(user);
      } else {
        handleUserSignedOut();
      }
    });
  } catch (err) {
    state.authResolved = true;
    revealActiveView();
    showAlert(el.authError, formatFirebaseError(err));
  }
}

init();
