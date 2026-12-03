import { formatCurrency } from "./date-utils.js";

const CHART_JS_CDN = "https://cdn.jsdelivr.net/npm/chart.js@4.4.8/+esm";

let chartModulePromise = null;
let donutChartInstance = null;
let trendChartInstance = null;

async function loadChartJs() {
  if (!chartModulePromise) {
    chartModulePromise = import(CHART_JS_CDN).then((mod) => mod.default || mod.Chart || mod);
  }
  return chartModulePromise;
}

function getThemeColors() {
  const styles = getComputedStyle(document.documentElement);
  return {
    text: styles.getPropertyValue("--text").trim() || "#121826",
    muted: styles.getPropertyValue("--text-muted").trim() || "#5a6578",
    border: styles.getPropertyValue("--border").trim() || "#dde3ee",
    surface: styles.getPropertyValue("--surface").trim() || "#ffffff"
  };
}

/**
 * Renders or replaces the category breakdown doughnut chart.
 */
export async function renderCategoryDonutChart(canvas, categoryAggregates, currency) {
  if (!canvas) return;
  if (donutChartInstance) {
    donutChartInstance.destroy();
    donutChartInstance = null;
  }
  if (!categoryAggregates.length) return;

  let Chart;
  try {
    Chart = await loadChartJs();
  } catch {
    return;
  }

  const theme = getThemeColors();
  donutChartInstance = new Chart(canvas, {
    type: "doughnut",
    data: {
      labels: categoryAggregates.map((item) => item.category),
      datasets: [
        {
          data: categoryAggregates.map((item) => item.total),
          backgroundColor: categoryAggregates.map((item) => item.color),
          borderColor: theme.surface,
          borderWidth: 2,
          hoverOffset: 6
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: "64%",
      plugins: {
        legend: {
          display: false
        },
        tooltip: {
          callbacks: {
            label(ctx) {
              const value = ctx.parsed || 0;
              const entry = categoryAggregates[ctx.dataIndex];
              const pct = entry ? entry.percentage.toFixed(1) : "0.0";
              return `${ctx.label}: ${formatCurrency(value, currency)} (${pct}%)`;
            }
          }
        }
      }
    }
  });
}

/**
 * Renders or replaces the category-wise spending trend chart (line or stacked bar).
 */
export async function renderCategoryTrendChart(canvas, trendSeries, chartType, currency) {
  if (!canvas) return;
  if (trendChartInstance) {
    trendChartInstance.destroy();
    trendChartInstance = null;
  }
  if (!trendSeries.datasets.length) return;

  let Chart;
  try {
    Chart = await loadChartJs();
  } catch {
    return;
  }

  const theme = getThemeColors();
  const isStackedBar = chartType === "bar";

  trendChartInstance = new Chart(canvas, {
    type: isStackedBar ? "bar" : "line",
    data: {
      labels: trendSeries.labels,
      datasets: trendSeries.datasets.map((ds) => ({
        ...ds,
        borderRadius: isStackedBar ? 4 : 0
      }))
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: {
        mode: "index",
        intersect: false
      },
      plugins: {
        legend: {
          position: "bottom",
          labels: {
            color: theme.text,
            usePointStyle: true,
            boxWidth: 8,
            padding: 14
          }
        },
        tooltip: {
          callbacks: {
            label(ctx) {
              const val = ctx.parsed.y || 0;
              if (val === 0) return null;
              return `${ctx.dataset.label}: ${formatCurrency(val, currency)}`;
            }
          }
        }
      },
      scales: {
        x: {
          stacked: isStackedBar,
          ticks: {
            color: theme.muted,
            maxRotation: 0,
            autoSkip: true,
            maxTicksLimit: 10
          },
          grid: {
            display: false
          }
        },
        y: {
          stacked: isStackedBar,
          beginAtZero: true,
          ticks: {
            color: theme.muted,
            callback(value) {
              return formatCurrency(value, currency);
            }
          },
          grid: {
            color: theme.border
          }
        }
      }
    }
  });
}
