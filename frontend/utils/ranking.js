import { METRIC_ORDER, normalizeMetricDirections } from "../constants/metrics";

/**
 * Extract a finite numeric value for a reliable metric on a product, or null.
 */
export function getReliableMetricValue(product, metricKey) {
  const m = product?.metrics?.[metricKey];
  if (!m || m.quality_status !== "reliable" || m.value === null || m.value === undefined) {
    return null;
  }
  const num = Number(m.value);
  return Number.isFinite(num) ? num : null;
}

/**
 * Format a metric value for display (EUR prefix for price, raw number otherwise).
 */
export function formatMetricValue(metricKey, val) {
  if (val === null || val === undefined) return "-";
  if (metricKey === "price") return `€${Number(val).toFixed(2)}`;
  return `${val}`;
}

const defaultGetProduct = (item) => item?.product ?? item;
const defaultGetKey = (item) => {
  if (item?.key !== undefined && item?.key !== null) return String(item.key);
  const prod = defaultGetProduct(item);
  return prod?.barcode ? String(prod.barcode) : String(prod?.id ?? "");
};

/**
 * Compute dense ranks (1, 1, 2, ...) for a single metric across items.
 */
export function computeDenseRanks(
  items,
  metricKey,
  direction,
  { getProduct = defaultGetProduct, getKey = defaultGetKey } = {}
) {
  const validValues = [];
  for (const item of items) {
    const val = getReliableMetricValue(getProduct(item), metricKey);
    if (val !== null) validValues.push(val);
  }
  if (validValues.length === 0) return {};

  const distinct = Array.from(new Set(validValues)).sort((a, b) =>
    direction === "most" ? b - a : a - b
  );
  const valToRank = new Map(distinct.map((v, idx) => [v, idx + 1]));

  const ranks = {};
  for (const item of items) {
    const val = getReliableMetricValue(getProduct(item), metricKey);
    ranks[getKey(item)] = val !== null ? valToRank.get(val) ?? null : null;
  }
  return ranks;
}

/**
 * Compute dense ranks across all supported metrics using per-metric directions.
 */
export function computeAllMetricRanks(
  items,
  metricDirections,
  options = {}
) {
  const effectiveDirections = normalizeMetricDirections(metricDirections);
  const result = {};
  for (const metricKey of METRIC_ORDER) {
    result[metricKey] = computeDenseRanks(
      items,
      metricKey,
      effectiveDirections[metricKey],
      options
    );
  }
  return result;
}

function compareNames(prodA, prodB) {
  return (prodA?.name || "").localeCompare(prodB?.name || "", undefined, {
    sensitivity: "base",
  });
}

/**
 * Sort items deterministically by primary metric, secondary fallback criteria, and name.
 * Mirrors backend/services/ranking.py ordering.
 */
export function sortItemsByMetric(
  items,
  primaryMetric,
  metricDirections,
  { getProduct = defaultGetProduct } = {}
) {
  const effectiveDirections = normalizeMetricDirections(metricDirections);
  const primaryDir = effectiveDirections[primaryMetric] || "least";
  const secondaryMetrics = METRIC_ORDER.filter((m) => m !== primaryMetric);

  return [...items].sort((a, b) => {
    const prodA = getProduct(a);
    const prodB = getProduct(b);
    const valA = getReliableMetricValue(prodA, primaryMetric);
    const valB = getReliableMetricValue(prodB, primaryMetric);

    if (valA !== null && valB !== null) {
      if (valA !== valB) {
        return primaryDir === "most" ? valB - valA : valA - valB;
      }
      return compareNames(prodA, prodB);
    }
    if (valA !== null) return -1;
    if (valB !== null) return 1;

    // Both missing primary metric: sort by secondary criteria in configured directions
    for (const m of secondaryMetrics) {
      const sA = getReliableMetricValue(prodA, m);
      const sB = getReliableMetricValue(prodB, m);
      if (sA !== null && sB !== null) {
        if (sA !== sB) {
          return effectiveDirections[m] === "most" ? sB - sA : sA - sB;
        }
      } else if (sA !== null) {
        return -1;
      } else if (sB !== null) {
        return 1;
      }
    }

    return compareNames(prodA, prodB);
  });
}
