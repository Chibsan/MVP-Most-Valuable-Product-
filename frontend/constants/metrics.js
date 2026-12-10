import React, { createContext, useCallback, useContext, useMemo, useState } from "react";

export const BASE_METRICS = [
  { metric: "protein", name: "Protein", shortLabel: "Prot", defaultDirection: "most" },
  { metric: "calories", name: "Calories", shortLabel: "Cal", defaultDirection: "least" },
  { metric: "carbohydrates", name: "Carbs", shortLabel: "Carb", defaultDirection: "least" },
  { metric: "fat", name: "Fat", shortLabel: "Fat", defaultDirection: "least" },
  { metric: "fibre", name: "Fibre", shortLabel: "Fibr", defaultDirection: "most" },
  { metric: "price", name: "Price", shortLabel: "€/100g", defaultDirection: "least" },
];

export const METRIC_ORDER = BASE_METRICS.map((m) => m.metric);

export const METRIC_SHORT_LABELS = Object.fromEntries(
  BASE_METRICS.map((m) => [m.metric, m.shortLabel])
);

export const METRIC_META_BY_KEY = Object.fromEntries(
  BASE_METRICS.map((m) => [m.metric, m])
);

export const DEFAULT_METRIC_DIRECTIONS = Object.fromEntries(
  BASE_METRICS.map((m) => [m.metric, m.defaultDirection])
);

export function formatMetricOptionLabel(metricMeta, direction) {
  const prefix = direction === "most" ? "Most" : "Least";
  return `${prefix} ${metricMeta.name}`;
}

export function normalizeMetricDirections(rawDirections) {
  const normalized = { ...DEFAULT_METRIC_DIRECTIONS };
  if (!rawDirections || typeof rawDirections !== "object") {
    return normalized;
  }
  for (const metricKey of METRIC_ORDER) {
    const dir = rawDirections[metricKey];
    if (dir === "most" || dir === "least") {
      normalized[metricKey] = dir;
    }
  }
  return normalized;
}

export function buildMetricOptions(directions = DEFAULT_METRIC_DIRECTIONS) {
  const normalized = normalizeMetricDirections(directions);
  return BASE_METRICS.map((meta) => {
    const direction = normalized[meta.metric];
    return {
      ...meta,
      direction,
      label: formatMetricOptionLabel(meta, direction),
    };
  });
}

export const METRIC_OPTIONS = buildMetricOptions(DEFAULT_METRIC_DIRECTIONS);

export function serializeDirectionsParam(directions = DEFAULT_METRIC_DIRECTIONS) {
  const normalized = normalizeMetricDirections(directions);
  return METRIC_ORDER.map((metric) => `${metric}:${normalized[metric]}`).join(",");
}

export const DEFAULT_METRIC_KEY = "calories";
const STORAGE_KEY = "mvp4u.default_ranking_metric";
const DIRECTIONS_STORAGE_KEY = "mvp4u.metric_directions";

let inMemoryDefaultMetric = DEFAULT_METRIC_KEY;
let inMemoryMetricDirections = { ...DEFAULT_METRIC_DIRECTIONS };

export function getSavedDefaultMetricKey() {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      if (stored && METRIC_META_BY_KEY[stored]) {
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
  if (!METRIC_META_BY_KEY[metricKey]) return;
  inMemoryDefaultMetric = metricKey;
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, metricKey);
    }
  } catch {
    // Ignore storage access errors
  }
}

export function getSavedMetricDirections() {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      const raw = window.localStorage.getItem(DIRECTIONS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const normalized = normalizeMetricDirections(parsed);
        inMemoryMetricDirections = normalized;
        return normalized;
      }
    }
  } catch {
    // Ignore storage or JSON parse errors
  }
  return { ...inMemoryMetricDirections };
}

export function saveMetricDirections(directions) {
  const normalized = normalizeMetricDirections(directions);
  inMemoryMetricDirections = normalized;
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(DIRECTIONS_STORAGE_KEY, JSON.stringify(normalized));
    }
  } catch {
    // Ignore storage access errors
  }
  return normalized;
}

/**
 * Resolve the user's default ranking metric option.
 */
export function getDefaultMetricOption(
  preferredMetric = getSavedDefaultMetricKey(),
  directions = getSavedMetricDirections()
) {
  const options = buildMetricOptions(directions);
  return options.find((opt) => opt.metric === preferredMetric) || options[0];
}

const RankingPreferencesContext = createContext(null);

export function RankingPreferencesProvider({ children }) {
  const [defaultMetricKey, setDefaultMetricKeyState] = useState(() =>
    getSavedDefaultMetricKey()
  );
  const [metricDirections, setMetricDirectionsState] = useState(() =>
    getSavedMetricDirections()
  );

  const setDefaultMetricKey = useCallback((metricKey) => {
    if (!METRIC_META_BY_KEY[metricKey]) return;
    saveDefaultMetricKey(metricKey);
    setDefaultMetricKeyState(metricKey);
  }, []);

  const setMetricDirection = useCallback((metricKey, direction) => {
    if (!METRIC_META_BY_KEY[metricKey]) return;
    if (direction !== "most" && direction !== "least") return;
    setMetricDirectionsState((prev) => {
      if (prev[metricKey] === direction) return prev;
      return saveMetricDirections({ ...prev, [metricKey]: direction });
    });
  }, []);

  const resetPreferences = useCallback(() => {
    saveDefaultMetricKey(DEFAULT_METRIC_KEY);
    setDefaultMetricKeyState(DEFAULT_METRIC_KEY);
    const defaults = saveMetricDirections(DEFAULT_METRIC_DIRECTIONS);
    setMetricDirectionsState(defaults);
  }, []);

  const metricOptions = useMemo(
    () => buildMetricOptions(metricDirections),
    [metricDirections]
  );

  const defaultMetricOption = useMemo(
    () =>
      metricOptions.find((opt) => opt.metric === defaultMetricKey) ||
      metricOptions[0],
    [metricOptions, defaultMetricKey]
  );

  const value = useMemo(
    () => ({
      defaultMetricKey,
      metricDirections,
      metricOptions,
      defaultMetricOption,
      setDefaultMetricKey,
      setMetricDirection,
      resetPreferences,
    }),
    [
      defaultMetricKey,
      metricDirections,
      metricOptions,
      defaultMetricOption,
      setDefaultMetricKey,
      setMetricDirection,
      resetPreferences,
    ]
  );

  return (
    <RankingPreferencesContext.Provider value={value}>
      {children}
    </RankingPreferencesContext.Provider>
  );
}

export function useRankingPreferences() {
  const ctx = useContext(RankingPreferencesContext);
  if (ctx) return ctx;

  // Fallback for isolated component rendering without provider
  const defaultKey = getSavedDefaultMetricKey();
  const directions = getSavedMetricDirections();
  const metricOptions = buildMetricOptions(directions);
  return {
    defaultMetricKey: defaultKey,
    metricDirections: directions,
    metricOptions,
    defaultMetricOption: getDefaultMetricOption(defaultKey, directions),
    setDefaultMetricKey: saveDefaultMetricKey,
    setMetricDirection: (metricKey, direction) =>
      saveMetricDirections({ ...directions, [metricKey]: direction }),
    resetPreferences: () => {
      saveDefaultMetricKey(DEFAULT_METRIC_KEY);
      saveMetricDirections(DEFAULT_METRIC_DIRECTIONS);
    },
  };
}
