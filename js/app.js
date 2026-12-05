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
  getLastNMonthsRange,
  getMonthRange,
  getTodayLocalISO,
  getWeekRange
} from "./date-utils.js";
import {
  aggregateByCategory,
  buildCategoryTrendSeries,
  computeSummaryStats,
  expensesToCsv,
  filterExpenses,
  isExcludedFromSpendTotals
} from "./analytics.js";
import {
  addExpense,
  deleteExpense,
  formatFirebaseError,
  saveUserProfile,
  sendPasswordReset,
  signInWithEmail,
  signOutUser,
  signUpWithEmail,
  subscribeAuthState,
  subscribeExpenses,
  subscribeUserProfile,
  updateExpense
} from "./firebase-client.js";
import { renderCategoryDonutChart, renderCategoryTrendChart } from "./charts.js";

const THEME_STORAGE_KEY = "expense_tracker_theme";
const IOS_TIP_DISMISSED_KEY = "expense_tracker_ios_tip_dismissed";

const state = {
  user: null,
  profile: {
    displayName: "",
    currency: "INR",
    customCategories: []
  },
  draftCustomCategories: [],
  expenses: [],
  loadingExpenses: false,
  period: "day", // "day" | "week" | "month" | "6months" | "custom"
  filterDate: getTodayLocalISO(),
  filterStartDate: getTodayLocalISO(),
  filterEndDate: getTodayLocalISO(),
  filterCategory: "ALL",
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
  installAppBtn: document.getElementById("installAppBtn"),
  themeToggleBtn: document.getElementById("themeToggleBtn"),
  settingsBtn: document.getElementById("settingsBtn"),
  signOutBtn: document.getElementById("signOutBtn"),

  expenseForm: document.getElementById("expenseForm"),
  expenseDate: document.getElementById("expenseDate"),
  resetDateTodayBtn: document.getElementById("resetDateTodayBtn"),
  expenseAmount: document.getElementById("expenseAmount"),
  amountCurrencyLabel: document.getElementById("amountCurrencyLabel"),
  amountCurrencySymbol: document.getElementById("amountCurrencySymbol"),
  expenseCategory: document.getElementById("expenseCategory"),
  expensePaymentMethod: document.getElementById("expensePaymentMethod"),
  expenseNote: document.getElementById("expenseNote"),
  expenseIsSettlement: document.getElementById("expenseIsSettlement"),
  expenseFormError: document.getElementById("expenseFormError"),
  saveExpenseBtn: document.getElementById("saveExpenseBtn"),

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
  exportCsvBtn: document.getElementById("exportCsvBtn"),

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
  newCustomCategoryInput: document.getElementById("newCustomCategoryInput"),
  addCustomCategoryBtn: document.getElementById("addCustomCategoryBtn"),
  customCategoryList: document.getElementById("customCategoryList"),
  settingsError: document.getElementById("settingsError"),
  saveSettingsBtn: document.getElementById("saveSettingsBtn"),

  resetPasswordDialog: document.getElementById("resetPasswordDialog"),
  resetPasswordForm: document.getElementById("resetPasswordForm"),
  resetEmailInput: document.getElementById("resetEmailInput"),
  resetError: document.getElementById("resetError"),
  sendResetBtn: document.getElementById("sendResetBtn"),

  toastRegion: document.getElementById("toastRegion")
};

function getAllCategories() {
  const seen = new Set(DEFAULT_CATEGORIES);
  const merged = [...DEFAULT_CATEGORIES];
  for (const cat of state.profile.customCategories || []) {
    if (cat && !seen.has(cat)) {
      seen.add(cat);
      merged.push(cat);
    }
  }
  return merged;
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
  const selects = [el.expenseCategory, el.editExpenseCategory];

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

  for (const item of filtered) {
    const tr = document.createElement("tr");
    const isSettlement = isExcludedFromSpendTotals(item);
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

    actionWrap.append(editBtn, deleteBtn);
    actionsTd.appendChild(actionWrap);

    tr.append(dateTd, catTd, noteTd, amountTd, actionsTd);
    el.expenseTableBody.appendChild(tr);
  }
}

function renderDashboard() {
  if (!state.user) return;
  const currency = state.profile.currency || "INR";
  const allCategories = getAllCategories();
  const todayISO = getTodayLocalISO();
  const activeRange = getActiveDateRange();

  const filtered = filterExpenses(state.expenses, {
    startDate: activeRange.startDate,
    endDate: activeRange.endDate,
    category: state.filterCategory
  });

  const stats = computeSummaryStats(state.expenses, filtered, todayISO, allCategories);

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

  el.historySubtitle.textContent = `Showing ${activeRange.label}${state.filterCategory !== "ALL" ? ` · ${state.filterCategory}` : ""}`;
  el.historyCountBadge.textContent = `${filtered.length} item${filtered.length === 1 ? "" : "s"}`;
  renderExpenseTable(filtered, allCategories, currency);

  // Category breakdown
  const includeTransfers = isSettlementCategory(state.filterCategory);
  const aggregates = aggregateByCategory(filtered, allCategories, { includeTransfers });
  el.breakdownSubtitle.textContent = `Category share for ${activeRange.label}`;
  el.donutEmptyState.hidden = aggregates.length > 0;
  renderBreakdownList(aggregates, currency);
  renderCategoryDonutChart(el.categoryDonutChart, aggregates, currency);

  // Category-wise trends over time
  const trendRange = getTrendRange(activeRange);
  const trendSource = filterExpenses(state.expenses, {
    startDate: trendRange.startDate,
    endDate: trendRange.endDate,
    category: state.filterCategory
  });
  const trendSeries = buildCategoryTrendSeries(
    trendSource,
    state.trendGranularity,
    trendRange.startDate,
    trendRange.endDate,
    allCategories,
    { includeTransfers }
  );
  el.trendSubtitle.textContent = trendRange.subtitle;
  el.trendEmptyState.hidden = trendSeries.datasets.length > 0;
  renderCategoryTrendChart(el.categoryTrendChart, trendSeries, state.trendChartType, currency);
}

function setPeriodMode(mode) {
  state.period = mode;
  for (const btn of el.periodButtons) {
    btn.classList.toggle("is-active", btn.dataset.period === mode);
  }
  el.singleDateControl.hidden = mode !== "day";
  el.customRangeControls.hidden = mode !== "custom";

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
  el.editExpenseCategory.value = item.category;
  el.editExpensePaymentMethod.value = item.paymentMethod === "credit_card" ? "credit_card" : "cash_bank";
  el.editExpenseNote.value = item.note || "";
  el.editExpenseIsSettlement.checked = isExcludedFromSpendTotals(item);
  el.editExpenseDialog.showModal();
}

function openDeleteDialog(item) {
  state.pendingDeleteId = item.id;
  const currency = state.profile.currency || "INR";
  el.deleteConfirmText.textContent = `Delete ${item.category} expense of ${formatCurrency(item.amount, currency)} on ${formatDisplayDate(item.date)}?`;
  el.deleteConfirmDialog.showModal();
}

function renderCustomCategoryTags() {
  el.customCategoryList.replaceChildren();
  for (const cat of state.draftCustomCategories) {
    const li = document.createElement("li");
    li.className = "tag-chip";
    const span = document.createElement("span");
    span.textContent = cat;
    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.setAttribute("aria-label", `Remove ${cat}`);
    removeBtn.textContent = "✕";
    removeBtn.addEventListener("click", () => {
      state.draftCustomCategories = state.draftCustomCategories.filter((c) => c !== cat);
      renderCustomCategoryTags();
    });
    li.append(span, removeBtn);
    el.customCategoryList.appendChild(li);
  }
}

function openSettingsDialog() {
  showAlert(el.settingsError, "");
  el.settingsDisplayName.value = state.profile.displayName || state.user?.displayName || "";
  el.settingsCurrency.value = state.profile.currency || "INR";
  state.draftCustomCategories = [...(state.profile.customCategories || [])];
  el.newCustomCategoryInput.value = "";
  renderCustomCategoryTags();
  el.settingsDialog.showModal();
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

async function handleUserSignedIn(user) {
  state.user = user;
  state.loadingExpenses = true;
  state.profile = {
    displayName: user.displayName || "",
    currency: "INR",
    customCategories: []
  };

  const todayISO = getTodayLocalISO();
  el.expenseDate.value = todayISO;
  el.filterDate.value = todayISO;
  el.filterStartDate.value = getMonthRange(todayISO).start;
  el.filterEndDate.value = todayISO;
  state.filterDate = todayISO;
  state.filterStartDate = el.filterStartDate.value;
  state.filterEndDate = todayISO;

  el.authView.hidden = true;
  el.appView.hidden = false;
  el.userBadge.textContent = user.displayName ? `${user.displayName} (${user.email})` : user.email;
  updateCurrencyIndicators();
  populateCategorySelects();
  renderDashboard();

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
              : []
          };
          el.userBadge.textContent = state.profile.displayName
            ? `${state.profile.displayName} (${user.email})`
            : user.email;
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

    state.unsubExpenses = await subscribeExpenses(
      user.uid,
      (items) => {
        state.loadingExpenses = false;
        state.expenses = items;
        renderDashboard();
      },
      (err) => {
        state.loadingExpenses = false;
        showToast(formatFirebaseError(err));
        renderDashboard();
      }
    );
  } catch (err) {
    state.loadingExpenses = false;
    showToast(formatFirebaseError(err));
    renderDashboard();
  }
}

function handleUserSignedOut() {
  cleanupUserSubscriptions();
  state.user = null;
  state.expenses = [];
  state.loadingExpenses = false;
  showAlert(el.authError, "");
  showAlert(el.authInfo, "");
  el.appView.hidden = true;
  el.authView.hidden = false;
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

  el.signOutBtn.addEventListener("click", async () => {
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
    el.expenseDate.value = getTodayLocalISO();
  });

  el.expenseCategory.addEventListener("change", () => {
    el.expenseIsSettlement.checked = isSettlementCategory(el.expenseCategory.value);
  });

  el.editExpenseCategory.addEventListener("change", () => {
    el.editExpenseIsSettlement.checked = isSettlementCategory(el.editExpenseCategory.value);
  });

  el.expenseForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    showAlert(el.expenseFormError, "");
    if (!state.user) return;

    const date = el.expenseDate.value;
    const amount = Number(el.expenseAmount.value);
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
      el.expenseAmount.value = "";
      el.expenseNote.value = "";
      el.expenseIsSettlement.checked = isSettlementCategory(el.expenseCategory.value);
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

  el.filterDate.addEventListener("change", () => {
    state.filterDate = el.filterDate.value || getTodayLocalISO();
    renderDashboard();
  });

  el.filterStartDate.addEventListener("change", () => {
    state.filterStartDate = el.filterStartDate.value || getTodayLocalISO();
    renderDashboard();
  });

  el.filterEndDate.addEventListener("change", () => {
    state.filterEndDate = el.filterEndDate.value || getTodayLocalISO();
    renderDashboard();
  });

  el.filterCategory.addEventListener("change", () => {
    state.filterCategory = el.filterCategory.value || "ALL";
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
      category: state.filterCategory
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
    el.saveSettingsBtn.disabled = true;
    try {
      await saveUserProfile(state.user.uid, {
        displayName,
        currency: el.settingsCurrency.value,
        customCategories: state.draftCustomCategories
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
  el.expenseDate.value = todayISO;
  el.filterDate.value = todayISO;
  el.filterStartDate.value = getMonthRange(todayISO).start;
  el.filterEndDate.value = todayISO;
  populateCategorySelects();
  bindEvents();

  if (!isFirebaseConfigured()) {
    el.setupBanner.hidden = false;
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
    showAlert(el.authError, formatFirebaseError(err));
  }
}

init();
