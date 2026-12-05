export const METRIC_OPTIONS = [
  { label: "Most Protein", shortLabel: "Prot", metric: "protein", direction: "most" },
  { label: "Least Calories", shortLabel: "Cal", metric: "calories", direction: "least" },
  { label: "Least Carbs", shortLabel: "Carb", metric: "carbohydrates", direction: "least" },
  { label: "Least Fat", shortLabel: "Fat", metric: "fat", direction: "least" },
  { label: "Most Fibre", shortLabel: "Fibr", metric: "fibre", direction: "most" },
  { label: "Least Price", shortLabel: "€/100g", metric: "price", direction: "least" },
];

export const METRIC_ORDER = METRIC_OPTIONS.map((opt) => opt.metric);

export const METRIC_SHORT_LABELS = Object.fromEntries(
  METRIC_OPTIONS.map((opt) => [opt.metric, opt.shortLabel])
);

export const DEFAULT_METRIC_KEY = "calories";
const STORAGE_KEY = "mvp4u.default_ranking_metric";
let inMemoryDefaultMetric = DEFAULT_METRIC_KEY;

export function getSavedDefaultMetricKey() {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      if (stored && METRIC_OPTIONS.some((opt) => opt.metric === stored)) {
        inMemoryDefaultMetric = stored;
        return stored;
      }
    }
  } catch {
    // Ignore storage access errors (e.g. private browsing)
  }
  return inMemoryDefaultMetric;
}

export function saveDefaultMetricKey(metricKey) {
  if (!METRIC_OPTIONS.some((opt) => opt.metric === metricKey)) return;
  inMemoryDefaultMetric = metricKey;
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, metricKey);
    }
  } catch {
    // Ignore storage access errors
  }
}

/**
 * Resolve the user's default ranking metric option.
 */
export function getDefaultMetricOption(preferredMetric = getSavedDefaultMetricKey()) {
  return METRIC_OPTIONS.find((opt) => opt.metric === preferredMetric) || METRIC_OPTIONS[0];
}
