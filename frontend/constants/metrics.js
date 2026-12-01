export const METRIC_OPTIONS = [
  { label: "Most Protein", shortLabel: "Prot", metric: "protein", direction: "most" },
  { label: "Least Calories", shortLabel: "Cal", metric: "calories", direction: "least" },
  { label: "Least Carbs", shortLabel: "Carb", metric: "carbohydrates", direction: "least" },
  { label: "Least Fat", shortLabel: "Fat", metric: "fat", direction: "least" },
  { label: "Most Fibre", shortLabel: "Fibr", metric: "fibre", direction: "most" },
];

export const METRIC_ORDER = METRIC_OPTIONS.map((opt) => opt.metric);

export const METRIC_SHORT_LABELS = Object.fromEntries(
  METRIC_OPTIONS.map((opt) => [opt.metric, opt.shortLabel])
);

export const DEFAULT_METRIC_KEY = "protein";

/**
 * Resolve the user's default ranking metric option.
 * Centralized here so future Settings persistence can plug in cleanly.
 */
export function getDefaultMetricOption(preferredMetric = DEFAULT_METRIC_KEY) {
  return METRIC_OPTIONS.find((opt) => opt.metric === preferredMetric) || METRIC_OPTIONS[0];
}
