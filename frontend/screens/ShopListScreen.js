import React, { useState, useMemo, useEffect, useCallback, useLayoutEffect, useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  FlatList,
  ActivityIndicator,
} from "react-native";
import { useIsFocused } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { API_URL } from "../config";
import { FOOD_CATEGORIES } from "../constants/categories";
import {
  METRIC_OPTIONS,
  METRIC_ORDER,
  METRIC_SHORT_LABELS,
  getDefaultMetricOption,
  getSavedDefaultMetricKey,
  saveDefaultMetricKey,
} from "../constants/metrics";
import { useAppTheme } from "../constants/theme";
import ProductThumbnail from "../components/ProductThumbnail";
import DefaultMetricModal, {
  DefaultMetricHeaderButton,
} from "../components/DefaultMetricModal";

const DEFAULT_DIRECTIONS = Object.fromEntries(
  METRIC_OPTIONS.map((opt) => [opt.metric, opt.direction])
);

const METRIC_META_BY_KEY = Object.fromEntries(
  METRIC_OPTIONS.map((opt) => [opt.metric, opt])
);

function getReliableMetricValue(product, metricKey) {
  const m = product?.metrics?.[metricKey];
  if (!m || m.quality_status !== "reliable" || m.value === null || m.value === undefined) {
    return null;
  }
  const num = Number(m.value);
  return Number.isFinite(num) ? num : null;
}

function formatMetricValue(metricKey, val) {
  if (val === null || val === undefined) return "-";
  if (metricKey === "price") return `€${Number(val).toFixed(2)}`;
  return `${val}`;
}

function computeDenseRanksForItems(listItems, metricKey, direction) {
  const validValues = [];
  for (const item of listItems) {
    const val = getReliableMetricValue(item.product, metricKey);
    if (val !== null) validValues.push(val);
  }
  if (validValues.length === 0) return {};

  const distinct = Array.from(new Set(validValues)).sort((a, b) =>
    direction === "most" ? b - a : a - b
  );
  const valToRank = new Map(distinct.map((v, idx) => [v, idx + 1]));

  const ranks = {};
  for (const item of listItems) {
    const val = getReliableMetricValue(item.product, metricKey);
    ranks[item.key] = val !== null ? valToRank.get(val) ?? null : null;
  }
  return ranks;
}

export default function ShopListScreen({ navigation }) {
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();
  const isFocused = useIsFocused();

  const initialMetric = useMemo(() => getDefaultMetricOption(), []);
  const [defaultMetricKey, setDefaultMetricKey] = useState(() =>
    getSavedDefaultMetricKey()
  );
  const [settingsVisible, setSettingsVisible] = useState(false);

  const [selectedCategoryId, setSelectedCategoryId] = useState(
    FOOD_CATEGORIES[0].value
  );
  const [categoryCounts, setCategoryCounts] = useState({});
  const [categoryTotals, setCategoryTotals] = useState({});
  const [products, setProducts] = useState([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [catalogError, setCatalogError] = useState(null);
  const nutritionRefreshTimer = useRef(null);

  // Map of productKey -> { key, product, categoryName, checked }
  const [shopList, setShopList] = useState({});
  const [viewMode, setViewMode] = useState("browse"); // "browse" | "summary"

  // Ranking controls (initialized from shared saved default metric)
  const [rankMetric, setRankMetric] = useState(initialMetric.metric);
  const [rankOrder, setRankOrder] = useState(initialMetric.direction);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <DefaultMetricHeaderButton
          onPress={() => setSettingsVisible(true)}
          theme={theme}
        />
      ),
    });
  }, [navigation, theme]);

  useEffect(() => {
    if (isFocused) {
      setDefaultMetricKey(getSavedDefaultMetricKey());
    }
  }, [isFocused]);

  const fetchCategoryMeta = useCallback(async () => {
    try {
      const response = await fetch(`${API_URL}/catalog/categories`);
      if (!response.ok) return null;
      const data = await response.json();
      const counts = {};
      const totals = {};
      const stale = {};
      for (const cat of data.categories || []) {
        counts[cat.key] = cat.product_count || 0;
        totals[cat.key] = cat.total_remote_items || 0;
        stale[cat.key] = Boolean(cat.is_stale);
      }
      setCategoryCounts(counts);
      setCategoryTotals(totals);
      return { counts, totals, stale };
    } catch {
      return null;
    }
  }, []);

  const fetchCategoryRanking = useCallback(
    async (categoryKey) => {
      const url = `${API_URL}/products/ranking?category=${encodeURIComponent(
        categoryKey
      )}&metric=${encodeURIComponent(rankMetric)}&direction=${encodeURIComponent(
        rankOrder
      )}`;
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`Server returned ${response.status}`);
      }
      const data = await response.json();
      const list = Array.isArray(data) ? data : [];
      setProducts(list);
      return list;
    },
    [rankMetric, rankOrder]
  );

  const scheduleNutritionRefresh = useCallback(
    (categoryKey, list) => {
      if (nutritionRefreshTimer.current) {
        clearTimeout(nutritionRefreshTimer.current);
        nutritionRefreshTimer.current = null;
      }
      const hasMissingNutrition = list.some(
        (p) => getReliableMetricValue(p, "calories") === null
      );
      if (hasMissingNutrition) {
        nutritionRefreshTimer.current = setTimeout(() => {
          fetchCategoryRanking(categoryKey).catch(() => {});
        }, 4000);
      }
    },
    [fetchCategoryRanking]
  );

  useEffect(() => {
    return () => {
      if (nutritionRefreshTimer.current) {
        clearTimeout(nutritionRefreshTimer.current);
      }
    };
  }, []);

  const triggerSync = useCallback(
    async (categoryKey, { offset = 0, force = false } = {}) => {
      const params = new URLSearchParams({
        category: categoryKey,
        offset: String(offset),
        limit: "24",
        background_nutrition: "true",
      });
      if (force) params.set("force", "true");
      await fetch(`${API_URL}/catalog/sync?${params.toString()}`, {
        method: "POST",
      });
      await fetchCategoryMeta();
    },
    [fetchCategoryMeta]
  );

  const loadCategoryProducts = useCallback(
    async (categoryKey, { forceSync = false, isRefresh = false } = {}) => {
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoadingCatalog(true);
      }
      setCatalogError(null);

      try {
        const meta = await fetchCategoryMeta();
        const currentCount = meta?.counts?.[categoryKey] ?? 0;
        const isStale = meta?.stale?.[categoryKey] ?? false;

        if (forceSync || currentCount === 0) {
          try {
            await triggerSync(categoryKey, { offset: 0, force: forceSync });
          } catch {
            // Non-fatal: still attempt to read any cached DB rows
          }
          const list = await fetchCategoryRanking(categoryKey);
          scheduleNutritionRefresh(categoryKey, list);
        } else {
          // Serve cached DB rows immediately, then revalidate in background if stale
          const list = await fetchCategoryRanking(categoryKey);
          if (isStale) {
            triggerSync(categoryKey, { offset: 0, force: false })
              .then(() => fetchCategoryRanking(categoryKey))
              .then((refreshed) => scheduleNutritionRefresh(categoryKey, refreshed))
              .catch(() => {});
          }
        }
      } catch (err) {
        setCatalogError(`Could not load catalog: ${err.message}`);
      } finally {
        setLoadingCatalog(false);
        setRefreshing(false);
      }
    },
    [fetchCategoryMeta, fetchCategoryRanking, scheduleNutritionRefresh, triggerSync]
  );

  const handleLoadMore = async () => {
    if (loadingMore) return;
    setLoadingMore(true);
    try {
      await triggerSync(selectedCategoryId, {
        offset: products.length,
        force: false,
      });
      const list = await fetchCategoryRanking(selectedCategoryId);
      scheduleNutritionRefresh(selectedCategoryId, list);
    } catch {
      // Non-fatal: keep existing products visible
    } finally {
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    if (isFocused && viewMode === "browse") {
      loadCategoryProducts(selectedCategoryId);
    }
  }, [isFocused, viewMode, selectedCategoryId, loadCategoryProducts]);

  const activeCategoryLabel = useMemo(() => {
    return (
      FOOD_CATEGORIES.find((c) => c.value === selectedCategoryId)?.label ||
      selectedCategoryId
    );
  }, [selectedCategoryId]);

  const handleSelectDefaultMetric = (opt) => {
    saveDefaultMetricKey(opt.metric);
    setDefaultMetricKey(opt.metric);
    setRankMetric(opt.metric);
    setRankOrder(opt.direction);
    setSettingsVisible(false);
  };

  const handleMetricChipPress = (opt) => {
    setRankMetric(opt.metric);
    setRankOrder(opt.direction);
  };

  const toggleProductSelection = (product, categoryName) => {
    const key = product.barcode || String(product.id);
    setShopList((prev) => {
      if (prev[key]) {
        const updated = { ...prev };
        delete updated[key];
        return updated;
      }
      return {
        ...prev,
        [key]: {
          key,
          product,
          categoryName,
          checked: false,
        },
      };
    });
  };

  const toggleChecked = (itemKey) => {
    setShopList((prev) => {
      const existing = prev[itemKey];
      if (!existing) return prev;
      return {
        ...prev,
        [itemKey]: {
          ...existing,
          checked: !existing.checked,
        },
      };
    });
  };

  const listItems = useMemo(() => Object.values(shopList), [shopList]);

  // Dense ranks across all 6 metrics for items in the shop list
  const ranksByMetric = useMemo(() => {
    const result = {};
    for (const mKey of METRIC_ORDER) {
      const dir =
        mKey === rankMetric ? rankOrder : DEFAULT_DIRECTIONS[mKey] || "least";
      result[mKey] = computeDenseRanksForItems(listItems, mKey, dir);
    }
    return result;
  }, [listItems, rankMetric, rankOrder]);

  const rankedListItems = useMemo(() => {
    return [...listItems].sort((a, b) => {
      const valA = getReliableMetricValue(a.product, rankMetric);
      const valB = getReliableMetricValue(b.product, rankMetric);
      if (valA === null && valB === null) {
        return (a.product.name || "").localeCompare(b.product.name || "");
      }
      if (valA === null) return 1;
      if (valB === null) return -1;
      if (valA !== valB) {
        return rankOrder === "most" ? valB - valA : valA - valB;
      }
      return (a.product.name || "").localeCompare(b.product.name || "");
    });
  }, [listItems, rankMetric, rankOrder]);

  const activeMetricMeta = useMemo(
    () => METRIC_META_BY_KEY[rankMetric] || METRIC_OPTIONS[0],
    [rankMetric]
  );

  const totalCount = listItems.length;

  const totalPrice = useMemo(
    () =>
      listItems.reduce(
        (sum, item) => sum + (Number(item.product.price_eur) || 0),
        0
      ),
    [listItems]
  );

  const renderNutritionLine = (product) => {
    const m = product?.metrics;
    if (!m) return null;
    const cal = getReliableMetricValue(product, "calories");
    const prot = getReliableMetricValue(product, "protein");
    const carb = getReliableMetricValue(product, "carbohydrates");
    const fat = getReliableMetricValue(product, "fat");
    const fibre = getReliableMetricValue(product, "fibre");
    if (
      cal === null &&
      prot === null &&
      carb === null &&
      fat === null &&
      fibre === null
    ) {
      return null;
    }
    return (
      <Text style={[styles.nutritionMeta, { color: theme.textSecondary }]}>
        100g: {cal ?? "-"} kcal • P: {prot ?? "-"}g • C: {carb ?? "-"}g • F:{" "}
        {fat ?? "-"}g • Fibre: {fibre ?? "-"}g
      </Text>
    );
  };

  const renderPriceLine = (product) => {
    const hasPkg =
      product.price_eur !== null && product.price_eur !== undefined;
    const hasPer100 =
      product.price_per_100g !== null && product.price_per_100g !== undefined;
    if (!hasPkg && !hasPer100) return null;

    return (
      <Text style={[styles.productMeta, { color: theme.textSecondary }]}>
        {hasPkg ? `€${Number(product.price_eur).toFixed(2)}` : ""}
        {hasPkg && hasPer100 ? " • " : ""}
        {hasPer100 ? `€${Number(product.price_per_100g).toFixed(2)} / 100g` : ""}
      </Text>
    );
  };

  const renderBrowseItem = ({ item }) => {
    const itemKey = item.barcode || String(item.id);
    const isSelected = Boolean(shopList[itemKey]);

    return (
      <TouchableOpacity
        activeOpacity={0.7}
        style={[
          styles.productCard,
          {
            backgroundColor: theme.surface,
            borderColor: theme.border,
          },
          isSelected && {
            backgroundColor: theme.surfaceMuted,
            borderColor: theme.borderStrong,
            opacity: 0.65,
          },
        ]}
        onPress={() => toggleProductSelection(item, activeCategoryLabel)}
      >
        <View style={styles.thumbWrapper}>
          <ProductThumbnail uri={item.image_url} theme={theme} size={48} />
        </View>

        <View style={styles.productInfo}>
          <Text
            style={[
              styles.productName,
              { color: theme.text },
              isSelected && { color: theme.textSecondary },
            ]}
            numberOfLines={2}
          >
            {item.name || `Product ${item.barcode}`}
          </Text>
          {item.brand ? (
            <Text style={[styles.productBrand, { color: theme.textMuted }]}>
              {item.brand}
            </Text>
          ) : null}
          {renderPriceLine(item)}
          {renderNutritionLine(item)}
        </View>

        {isSelected && (
          <View
            style={[styles.selectedBadge, { backgroundColor: theme.primarySoft }]}
          >
            <Text style={[styles.selectedBadgeText, { color: theme.primary }]}>
              ✓ Added
            </Text>
          </View>
        )}
      </TouchableOpacity>
    );
  };

  const renderRankedSummaryItem = ({ item }) => {
    const primaryRank = ranksByMetric[rankMetric]?.[item.key] ?? null;
    const isRanked = primaryRank !== null;
    const isTopRank = primaryRank === 1;
    const metricValue = getReliableMetricValue(item.product, rankMetric);
    const metricUnit =
      item.product.metrics?.[rankMetric]?.unit ||
      (rankMetric === "price" ? "€/100g" : "");

    return (
      <TouchableOpacity
        activeOpacity={0.75}
        style={[
          styles.summaryCard,
          {
            backgroundColor: theme.surface,
            borderColor: theme.border,
          },
          isTopRank && {
            borderColor: theme.primary,
            borderWidth: 1.5,
            backgroundColor: theme.surfaceAccent,
          },
          item.checked && {
            backgroundColor: theme.surfaceMuted,
            opacity: 0.55,
          },
        ]}
        onPress={() => toggleChecked(item.key)}
      >
        <View style={styles.summaryTopRow}>
          <View
            style={[
              styles.rankBadge,
              {
                backgroundColor: isTopRank
                  ? theme.primary
                  : isRanked
                  ? theme.primarySoft
                  : theme.surfaceMuted,
              },
            ]}
          >
            <Text
              style={[
                styles.rankBadgeText,
                {
                  color: isTopRank
                    ? "#ffffff"
                    : isRanked
                    ? theme.primary
                    : theme.textMuted,
                },
              ]}
            >
              {isRanked ? `#${primaryRank}` : "N/R"}
            </Text>
          </View>

          <View style={styles.thumbWrapper}>
            <ProductThumbnail
              uri={item.product.image_url}
              theme={theme}
              size={46}
            />
          </View>

          <View style={styles.productInfo}>
            <View style={styles.badgeRow}>
              <Text style={[styles.categoryBadge, { color: theme.textMuted }]}>
                {item.categoryName}
              </Text>
              <View
                style={[styles.metricPill, { backgroundColor: theme.primarySoft }]}
              >
                <Text style={[styles.metricPillText, { color: theme.primary }]}>
                  {activeMetricMeta.shortLabel}:{" "}
                  {metricValue !== null
                    ? `${formatMetricValue(rankMetric, metricValue)}${
                        metricUnit && rankMetric !== "price"
                          ? ` ${metricUnit}`
                          : ""
                      }`
                    : "N/A"}
                </Text>
              </View>
            </View>

            <Text
              style={[
                styles.productName,
                { color: theme.text },
                item.checked && {
                  textDecorationLine: "line-through",
                  color: theme.textMuted,
                },
              ]}
              numberOfLines={2}
            >
              {item.checked ? "✓ " : ""}
              {item.product.name || `Product ${item.product.barcode}`}
            </Text>
            {renderPriceLine(item.product)}
          </View>

          <TouchableOpacity
            style={[styles.removeBtn, { backgroundColor: theme.surfaceMuted }]}
            onPress={() =>
              toggleProductSelection(item.product, item.categoryName)
            }
          >
            <Text
              style={[styles.removeBtnText, { color: theme.textSecondary }]}
            >
              Remove
            </Text>
          </TouchableOpacity>
        </View>

        {/* All-nutrient dense ranks row */}
        {item.product.metrics && (
          <View style={[styles.metricsRow, { borderColor: theme.border }]}>
            {METRIC_ORDER.map((mKey) => {
              if (mKey === rankMetric) return null;
              const mRank = ranksByMetric[mKey]?.[item.key] ?? null;
              const mVal = getReliableMetricValue(item.product, mKey);
              const hasRank = mRank !== null;
              return (
                <View
                  key={mKey}
                  style={[
                    styles.miniMetric,
                    { backgroundColor: theme.surfaceElevated },
                  ]}
                >
                  <View style={styles.miniTopRow}>
                    <Text
                      style={[styles.miniLabel, { color: theme.textMuted }]}
                    >
                      {METRIC_SHORT_LABELS[mKey] || mKey.slice(0, 4)}
                    </Text>
                    <Text
                      style={[
                        styles.miniRank,
                        {
                          color: hasRank ? theme.primary : theme.textMuted,
                          backgroundColor: hasRank
                            ? theme.primarySoft
                            : theme.surfaceMuted,
                        },
                      ]}
                    >
                      {hasRank ? `#${mRank}` : "N/R"}
                    </Text>
                  </View>
                  <Text style={[styles.miniVal, { color: theme.text }]}>
                    {formatMetricValue(mKey, mVal)}
                  </Text>
                </View>
              );
            })}
          </View>
        )}
      </TouchableOpacity>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {/* Top Mode Switcher: Select Products vs. Ranked Shop List */}
      <View
        style={[
          styles.tabBar,
          { backgroundColor: theme.surface, borderBottomColor: theme.border },
        ]}
      >
        <TouchableOpacity
          style={[
            styles.tab,
            viewMode === "browse" && { borderBottomColor: theme.primary },
          ]}
          onPress={() => setViewMode("browse")}
        >
          <Text
            style={[
              styles.tabText,
              { color: theme.textSecondary },
              viewMode === "browse" && { color: theme.primary },
            ]}
          >
            Select Products
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.tab,
            viewMode === "summary" && { borderBottomColor: theme.primary },
          ]}
          onPress={() => setViewMode("summary")}
        >
          <Text
            style={[
              styles.tabText,
              { color: theme.textSecondary },
              viewMode === "summary" && { color: theme.primary },
            ]}
          >
            View List ({totalCount})
          </Text>
        </TouchableOpacity>
      </View>

      {viewMode === "browse" ? (
        <View style={styles.flexOne}>
          {/* Category Selector (19 S-Kaupat categories) */}
          <View
            style={[
              styles.categoryWrapper,
              {
                backgroundColor: theme.surface,
                borderBottomColor: theme.border,
              },
            ]}
          >
            <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
              S-kaupat Categories
            </Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.categoryScroll}
            >
              {FOOD_CATEGORIES.map((category) => {
                const isSelected = category.value === selectedCategoryId;
                const count = categoryCounts[category.value];
                return (
                  <TouchableOpacity
                    key={category.value}
                    style={[
                      styles.categoryChip,
                      {
                        backgroundColor: theme.surfaceMuted,
                        borderColor: theme.border,
                      },
                      isSelected && {
                        backgroundColor: theme.primary,
                        borderColor: theme.primary,
                      },
                    ]}
                    onPress={() => setSelectedCategoryId(category.value)}
                  >
                    <Text
                      style={[
                        styles.categoryChipText,
                        { color: theme.textSecondary },
                        isSelected && { color: "#ffffff" },
                      ]}
                    >
                      {count !== undefined
                        ? `${category.label} (${count})`
                        : category.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>

          {/* Loading, Error/Retry, or Products under Selected Category */}
          {loadingCatalog && !refreshing ? (
            <ActivityIndicator
              size="large"
              color={theme.primary}
              style={{ marginTop: 40 }}
            />
          ) : catalogError ? (
            <View style={styles.emptyState}>
              <Text style={[styles.emptyTitle, { color: theme.text }]}>
                Catalog unavailable
              </Text>
              <Text style={[styles.emptySub, { color: theme.textSecondary }]}>
                {catalogError}
              </Text>
              <TouchableOpacity
                style={[styles.primaryButton, { backgroundColor: theme.primary }]}
                onPress={() =>
                  loadCategoryProducts(selectedCategoryId, { forceSync: true })
                }
              >
                <Text style={styles.primaryButtonText}>Retry</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <FlatList
              data={products}
              keyExtractor={(item) => item.barcode || String(item.id)}
              contentContainerStyle={[
                styles.productList,
                { paddingBottom: Math.max(96, insets.bottom + 90) },
              ]}
              renderItem={renderBrowseItem}
              refreshing={refreshing}
              onRefresh={() =>
                loadCategoryProducts(selectedCategoryId, {
                  forceSync: true,
                  isRefresh: true,
                })
              }
              ListFooterComponent={
                (categoryTotals[selectedCategoryId] || 0) > products.length ? (
                  <TouchableOpacity
                    style={[
                      styles.loadMoreBtn,
                      {
                        backgroundColor: theme.surface,
                        borderColor: theme.border,
                      },
                    ]}
                    onPress={handleLoadMore}
                    disabled={loadingMore}
                  >
                    {loadingMore ? (
                      <ActivityIndicator size="small" color={theme.primary} />
                    ) : (
                      <Text
                        style={[styles.loadMoreText, { color: theme.primary }]}
                      >
                        Load more ({products.length} of{" "}
                        {categoryTotals[selectedCategoryId]})
                      </Text>
                    )}
                  </TouchableOpacity>
                ) : null
              }
              ListEmptyComponent={
                <View style={styles.emptyState}>
                  <Text style={[styles.emptyTitle, { color: theme.text }]}>
                    No products found
                  </Text>
                  <Text
                    style={[styles.emptySub, { color: theme.textSecondary }]}
                  >
                    Pull down to sync this category from S-kaupat.
                  </Text>
                </View>
              }
            />
          )}

          {/* Bottom Action Bar to View Ranked List */}
          {totalCount > 0 && (
            <TouchableOpacity
              style={[
                styles.bottomBar,
                {
                  backgroundColor: theme.primary,
                  bottom: Math.max(16, insets.bottom + 12),
                },
              ]}
              onPress={() => setViewMode("summary")}
            >
              <Text style={styles.bottomBarText}>
                See Ranked Shop List ({totalCount} items)
              </Text>
              <Text style={styles.bottomBarPrice}>
                {totalPrice.toFixed(2)} €
              </Text>
            </TouchableOpacity>
          )}
        </View>
      ) : (
        /* Ranked Selected Shop List View */
        <View style={styles.flexOne}>
          {rankedListItems.length === 0 ? (
            <View style={styles.emptyState}>
              <Text style={[styles.emptyTitle, { color: theme.text }]}>
                Your shop list is empty
              </Text>
              <Text style={[styles.emptySub, { color: theme.textSecondary }]}>
                Tap any product in "Select Products" to add it to your list.
              </Text>
              <TouchableOpacity
                style={[styles.primaryButton, { backgroundColor: theme.primary }]}
                onPress={() => setViewMode("browse")}
              >
                <Text style={styles.primaryButtonText}>Browse Categories</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              {/* Ranking Filter Header: Nutrient Selector + Most/Least Toggle */}
              <View
                style={[
                  styles.rankControlPanel,
                  {
                    backgroundColor: theme.surface,
                    borderBottomColor: theme.border,
                  },
                ]}
              >
                <View style={styles.rankHeaderRow}>
                  <Text style={[styles.rankHeaderTitle, { color: theme.text }]}>
                    Rank By
                  </Text>

                  <View
                    style={[
                      styles.orderToggleGroup,
                      { backgroundColor: theme.surfaceMuted },
                    ]}
                  >
                    <TouchableOpacity
                      style={[
                        styles.orderToggleBtn,
                        rankOrder === "most" && {
                          backgroundColor: theme.primary,
                        },
                      ]}
                      onPress={() => setRankOrder("most")}
                    >
                      <Text
                        style={[
                          styles.orderToggleText,
                          { color: theme.textSecondary },
                          rankOrder === "most" && { color: "#ffffff" },
                        ]}
                      >
                        Most
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[
                        styles.orderToggleBtn,
                        rankOrder === "least" && {
                          backgroundColor: theme.primary,
                        },
                      ]}
                      onPress={() => setRankOrder("least")}
                    >
                      <Text
                        style={[
                          styles.orderToggleText,
                          { color: theme.textSecondary },
                          rankOrder === "least" && { color: "#ffffff" },
                        ]}
                      >
                        Least
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.metricScroll}
                >
                  {METRIC_OPTIONS.map((opt) => {
                    const isActive = opt.metric === rankMetric;
                    return (
                      <TouchableOpacity
                        key={opt.metric}
                        style={[
                          styles.metricChip,
                          {
                            backgroundColor: theme.surfaceMuted,
                            borderColor: theme.border,
                          },
                          isActive && {
                            backgroundColor: theme.primarySoft,
                            borderColor: theme.primary,
                          },
                        ]}
                        onPress={() => handleMetricChipPress(opt)}
                      >
                        <Text
                          style={[
                            styles.metricChipText,
                            { color: theme.textSecondary },
                            isActive && {
                              color: theme.primary,
                              fontWeight: "700",
                            },
                          ]}
                        >
                          {opt.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>

              {/* Ranked Product List */}
              <FlatList
                data={rankedListItems}
                keyExtractor={(item) => item.key}
                contentContainerStyle={styles.productList}
                renderItem={renderRankedSummaryItem}
              />

              {/* Summary Footer */}
              <View
                style={[
                  styles.summaryFooter,
                  {
                    backgroundColor: theme.surface,
                    borderTopColor: theme.border,
                    paddingBottom: Math.max(16, insets.bottom + 8),
                  },
                ]}
              >
                <View>
                  <Text
                    style={[styles.totalLabel, { color: theme.textSecondary }]}
                  >
                    Total ({totalCount} items)
                  </Text>
                  <Text style={[styles.totalAmount, { color: theme.text }]}>
                    {totalPrice.toFixed(2)} €
                  </Text>
                </View>
                <TouchableOpacity
                  style={[styles.clearBtn, { backgroundColor: theme.dangerBg }]}
                  onPress={() => setShopList({})}
                >
                  <Text
                    style={[styles.clearBtnText, { color: theme.dangerText }]}
                  >
                    Clear List
                  </Text>
                </TouchableOpacity>
              </View>
            </>
          )}
        </View>
      )}

      {/* Shared Default Ranking Mode Settings Modal */}
      <DefaultMetricModal
        visible={settingsVisible}
        defaultMetricKey={defaultMetricKey}
        onSelect={handleSelectDefaultMetric}
        onClose={() => setSettingsVisible(false)}
        theme={theme}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flexOne: { flex: 1 },
  tabBar: {
    flexDirection: "row",
    borderBottomWidth: 1,
  },
  tab: {
    flex: 1,
    paddingVertical: 14,
    alignItems: "center",
    borderBottomWidth: 2,
    borderBottomColor: "transparent",
  },
  tabText: { fontSize: 15, fontWeight: "600" },
  categoryWrapper: {
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: "600",
    paddingHorizontal: 16,
    marginBottom: 8,
  },
  categoryScroll: { paddingHorizontal: 12 },
  categoryChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    marginHorizontal: 4,
  },
  categoryChipText: { fontSize: 13, fontWeight: "600" },
  rankControlPanel: {
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  rankHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    marginBottom: 10,
  },
  rankHeaderTitle: {
    fontSize: 14,
    fontWeight: "700",
  },
  orderToggleGroup: {
    flexDirection: "row",
    borderRadius: 8,
    padding: 3,
  },
  orderToggleBtn: {
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 6,
  },
  orderToggleText: {
    fontSize: 13,
    fontWeight: "600",
  },
  metricScroll: {
    paddingHorizontal: 12,
  },
  metricChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 18,
    marginHorizontal: 4,
    borderWidth: 1,
  },
  metricChipText: {
    fontSize: 13,
    fontWeight: "600",
  },
  productList: { padding: 16, paddingBottom: 24 },
  productCard: {
    flexDirection: "row",
    alignItems: "center",
    padding: 12,
    borderRadius: 12,
    marginBottom: 10,
    borderWidth: 1,
  },
  summaryCard: {
    padding: 12,
    borderRadius: 12,
    marginBottom: 10,
    borderWidth: 1,
  },
  summaryTopRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  thumbWrapper: {
    marginRight: 10,
  },
  rankBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 10,
  },
  rankBadgeText: {
    fontSize: 13,
    fontWeight: "800",
  },
  badgeRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 3,
  },
  metricPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  metricPillText: {
    fontSize: 11,
    fontWeight: "700",
  },
  selectedBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  selectedBadgeText: {
    fontSize: 12,
    fontWeight: "700",
  },
  productInfo: { flex: 1, paddingRight: 8 },
  categoryBadge: {
    fontSize: 11,
    fontWeight: "700",
  },
  productName: { fontSize: 15, fontWeight: "600" },
  productBrand: { fontSize: 12, marginTop: 1 },
  productMeta: { fontSize: 12.5, marginTop: 3 },
  nutritionMeta: {
    fontSize: 11.5,
    marginTop: 3,
  },
  metricsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    borderTopWidth: 1,
    paddingTop: 10,
    marginTop: 10,
    gap: 6,
  },
  miniMetric: {
    alignItems: "center",
    flexGrow: 1,
    minWidth: 54,
    paddingVertical: 4,
    paddingHorizontal: 6,
    borderRadius: 6,
  },
  miniTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  miniLabel: { fontSize: 10, fontWeight: "600" },
  miniRank: {
    fontSize: 10,
    fontWeight: "700",
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 4,
  },
  miniVal: { fontSize: 12, fontWeight: "600", marginTop: 2 },
  removeBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  removeBtnText: {
    fontSize: 12,
    fontWeight: "600",
  },
  bottomBar: {
    position: "absolute",
    bottom: 16,
    left: 16,
    right: 16,
    borderRadius: 12,
    paddingVertical: 15,
    paddingHorizontal: 20,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    elevation: 4,
  },
  bottomBarText: { color: "#FFFFFF", fontSize: 16, fontWeight: "700" },
  bottomBarPrice: { color: "#FFFFFF", fontSize: 16, fontWeight: "700" },
  emptyState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  emptyTitle: { fontSize: 18, fontWeight: "700" },
  emptySub: {
    fontSize: 14,
    textAlign: "center",
    marginTop: 6,
    marginBottom: 20,
  },
  primaryButton: {
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 10,
  },
  primaryButtonText: { color: "#FFFFFF", fontWeight: "700", fontSize: 15 },
  loadMoreBtn: {
    marginTop: 4,
    marginBottom: 12,
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  loadMoreText: {
    fontSize: 14,
    fontWeight: "700",
  },
  summaryFooter: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 16,
    borderTopWidth: 1,
  },
  totalLabel: { fontSize: 13 },
  totalAmount: { fontSize: 20, fontWeight: "700" },
  clearBtn: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
  },
  clearBtnText: { fontWeight: "700", fontSize: 14 },
});
