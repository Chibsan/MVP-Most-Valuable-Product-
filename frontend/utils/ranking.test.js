import { describe, expect, test } from "bun:test";
import {
  buildMetricOptions,
  DEFAULT_METRIC_DIRECTIONS,
  serializeDirectionsParam,
} from "../constants/metrics";
import {
  computeAllMetricRanks,
  computeDenseRanks,
  formatMetricValue,
  getReliableMetricValue,
  sortItemsByMetric,
} from "./ranking";

function makeProduct(id, name, metricsMap) {
  const metrics = {};
  for (const [key, val] of Object.entries(metricsMap)) {
    metrics[key] =
      val === null
        ? { value: null, unit: "g", quality_status: "missing" }
        : { value: val, unit: key === "calories" ? "kcal" : "g", quality_status: "reliable" };
  }
  return { id, barcode: String(id).padStart(8, "0"), name, metrics };
}

describe("metrics configuration helpers", () => {
  test("buildMetricOptions updates labels dynamically for Most/Least", () => {
    const opts = buildMetricOptions({
      ...DEFAULT_METRIC_DIRECTIONS,
      calories: "most",
      price: "most",
      protein: "least",
    });
    const byKey = Object.fromEntries(opts.map((o) => [o.metric, o]));
    expect(byKey.calories.label).toBe("Most Calories");
    expect(byKey.price.label).toBe("Most Price");
    expect(byKey.protein.label).toBe("Least Protein");
    expect(byKey.fibre.label).toBe("Most Fibre");
  });

  test("serializeDirectionsParam outputs all metrics", () => {
    const param = serializeDirectionsParam({ calories: "most", price: "most" });
    expect(param).toContain("calories:most");
    expect(param).toContain("price:most");
    expect(param).toContain("protein:most");
  });
});

describe("client-side ranking utility", () => {
  const pA = makeProduct(1, "Alpha", { protein: 25, calories: 300, price: 1.5 });
  const pB = makeProduct(2, "Beta", { protein: 25, calories: 200, price: 0.9 });
  const pC = makeProduct(3, "Gamma", { protein: 12, calories: 400, price: 2.1 });
  const pMissing = makeProduct(4, "Delta", { protein: null, calories: 150, price: 0.7 });

  test("computeDenseRanks handles ties and both directions", () => {
    const mostProt = computeDenseRanks([pA, pB, pC, pMissing], "protein", "most");
    expect(mostProt["00000001"]).toBe(1);
    expect(mostProt["00000002"]).toBe(1);
    expect(mostProt["00000003"]).toBe(2);
    expect(mostProt["00000004"]).toBeNull();

    const mostCal = computeDenseRanks([pA, pB, pC, pMissing], "calories", "most");
    expect(mostCal["00000003"]).toBe(1);
    expect(mostCal["00000001"]).toBe(2);
    expect(mostCal["00000002"]).toBe(3);
    expect(mostCal["00000004"]).toBe(4);
  });

  test("sortItemsByMetric orders reliable values first, ties alphabetically, and unranked by secondary criteria", () => {
    const pMissing2 = makeProduct(5, "Epsilon", { protein: null, calories: 100, price: 0.5 });
    const sorted = sortItemsByMetric(
      [pC, pMissing, pB, pMissing2, pA],
      "protein",
      { ...DEFAULT_METRIC_DIRECTIONS, protein: "most", calories: "least" }
    );
    expect(sorted.map((p) => p.name)).toEqual([
      "Alpha",
      "Beta",
      "Gamma",
      "Epsilon",
      "Delta",
    ]);
  });

  test("computeAllMetricRanks respects per-metric Most/Least directions including price", () => {
    const ranks = computeAllMetricRanks([pA, pB, pC], {
      ...DEFAULT_METRIC_DIRECTIONS,
      price: "most",
      calories: "most",
    });
    expect(ranks.price["00000003"]).toBe(1); // 2.1 most expensive
    expect(ranks.price["00000001"]).toBe(2); // 1.5
    expect(ranks.price["00000002"]).toBe(3); // 0.9
    expect(ranks.calories["00000003"]).toBe(1); // 400
  });

  test("supports shop-list wrapper items via default accessor and formats prices", () => {
    const items = [
      { key: "k1", product: pA },
      { key: "k2", product: pB },
    ];
    const sorted = sortItemsByMetric(items, "price", { ...DEFAULT_METRIC_DIRECTIONS, price: "least" });
    expect(sorted.map((i) => i.key)).toEqual(["k2", "k1"]);
    expect(getReliableMetricValue(pA, "protein")).toBe(25);
    expect(formatMetricValue("price", 0.9)).toBe("€0.90");
  });
});
