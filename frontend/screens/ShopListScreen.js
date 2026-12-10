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
  serializeDirectionsParam,
  useRankingPreferences,
} from "../constants/metrics";
import { useAppTheme } from "../constants/theme";
import DefaultMetricModal, {
  DefaultMetricHeaderButton,
} from "../components/DefaultMetricModal";
import RankedProductCard from "../components/RankedProductCard";
import {
  computeAllMetricRanks,
  getReliableMetricValue,
  sortItemsByMetric,
} from "../utils/ranking";

export default function ShopListScreen({ navigation }) {
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();
  const isFocused = useIsFocused();

  const { defaultMetricKey, metricDirections, metricOptions } =
    useRankingPreferences();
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

  // Shared active ranking metric across both tabs (initialized from saved default)
  const [rankMetric, setRankMetric] = useState(() => defaultMetricKey);
  const rankMetricRef = useRef(rankMetric);
  const metricDirectionsRef = useRef(metricDirections);
  rankMetricRef.current = rankMetric;
  metricDirectionsRef.current = metricDirections;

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

  const fetchCategoryRanking = useCallback(async (categoryKey) => {
    const activeKey = rankMetricRef.current;
    const dirs = metricDirectionsRef.current;
    const activeDir = dirs[activeKey] || "least";
    const dirParam = encodeURIComponent(serializeDirectionsParam(dirs));
    const url = `${API_URL}/products/ranking?category=${encodeURIComponent(
      categoryKey
    )}&metric=${encodeURIComponent(activeKey)}&direction=${encodeURIComponent(
      activeDir
    )}&directions=${dirParam}`;
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Server returned ${response.status}`);
    }
    const data = await response.json();
    const list = Array.isArray(data) ? data : [];
    setProducts(list);
    return list;
  }, []);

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

  const handleMetricChipPress = (opt) => {
    setRankMetric(opt.metric);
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

  const activeMetricMeta = useMemo(
    () =>
      metricOptions.find((opt) => opt.metric === rankMetric) || metricOptions[0],
    [metricOptions, rankMetric]
  );

  // Instant client-side dense ranks and ordering for "Select Products"
  const browseRanksByMetric = useMemo(
    () => computeAllMetricRanks(products, metricDirections),
    [products, metricDirections]
  );

  const rankedBrowseProducts = useMemo(
    () => sortItemsByMetric(products, rankMetric, metricDirections),
    [products, rankMetric, metricDirections]
  );

  // Instant client-side dense ranks and ordering for "View List"
  const summaryRanksByMetric = useMemo(
    () => computeAllMetricRanks(listItems, metricDirections),
    [listItems, metricDirections]
  );

  const rankedListItems = useMemo(
    () => sortItemsByMetric(listItems, rankMetric, metricDirections),
    [listItems, rankMetric, metricDirections]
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

  const renderRankByBar = () => (
    <View
      style={[
        styles.rankControlPanel,
        {
          backgroundColor: theme.surface,
          borderBottomColor: theme.border,
        },
      ]}
    >
      <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
        Rank By
      </Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.metricScroll}
      >
        {metricOptions.map((opt) => {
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
  );

  const renderBrowseItem = ({ item }) => {
    const itemKey = item.barcode || String(item.id);
    const isSelected = Boolean(shopList[itemKey]);

    return (
      <RankedProductCard
        product={item}
        itemKey={itemKey}
        activeMetricMeta={activeMetricMeta}
        ranksByMetric={browseRanksByMetric}
        theme={theme}
        showBrand
        isAdded={isSelected}
        onPress={() => toggleProductSelection(item, activeCategoryLabel)}
        rightAccessory={
          isSelected ? (
            <View
              style={[
                styles.selectedBadge,
                { backgroundColor: theme.primarySoft },
              ]}
            >
              <Text style={[styles.selectedBadgeText, { color: theme.primary }]}>
                ✓ Added
              </Text>
            </View>
          ) : null
        }
      />
    );
  };

  const renderRankedSummaryItem = ({ item }) => (
    <RankedProductCard
      product={item.product}
      itemKey={item.key}
      activeMetricMeta={activeMetricMeta}
      ranksByMetric={summaryRanksByMetric}
      theme={theme}
      categoryLabel={item.categoryName}
      isChecked={item.checked}
      onPress={() => toggleChecked(item.key)}
      rightAccessory={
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
      }
    />
  );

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

          {/* Ranking Selector synced across Select Products and View List */}
          {renderRankByBar()}

          {/* Loading, Error/Retry, or Ranked Products under Selected Category */}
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
              data={rankedBrowseProducts}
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
              {/* Ranking Filter Header (Most/Least configured in Default dialog) */}
              {renderRankByBar()}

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

      {/* Shared Default Ranking Settings Modal */}
      <DefaultMetricModal
        visible={settingsVisible}
        onSelectDefaultMetric={(metricKey) => setRankMetric(metricKey)}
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
    paddingVertical: 10,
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
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: 1,
    marginHorizontal: 4,
  },
  categoryChipText: { fontSize: 13, fontWeight: "600" },
  rankControlPanel: {
    paddingVertical: 10,
    borderBottomWidth: 1,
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
  selectedBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  selectedBadgeText: {
    fontSize: 12,
    fontWeight: "700",
  },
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
