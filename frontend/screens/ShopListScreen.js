// frontend/screens/ShopListScreen.js
import React, { useState, useMemo, useEffect, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  FlatList,
  SafeAreaView,
  ActivityIndicator,
} from "react-native";
import { API_URL } from "../config";

const RANK_METRICS = [
  { key: "protein", label: "Protein", unit: "g" },
  { key: "calories", label: "Calories", unit: "kcal" },
  { key: "carbs", label: "Carbs", unit: "g" },
  { key: "fat", label: "Fat", unit: "g" },
  { key: "fiber", label: "Fiber", unit: "g" },
];

export default function ShopListScreen() {
  const [categories, setCategories] = useState([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [catalogError, setCatalogError] = useState(null);
  const [selectedCategoryId, setSelectedCategoryId] = useState(null);

  // Map of productId -> { product, categoryName, checked }
  const [shopList, setShopList] = useState({});
  const [viewMode, setViewMode] = useState("browse"); // 'browse' | 'summary'

  // Ranking controls (defaults to Most Protein)
  const [rankMetric, setRankMetric] = useState("protein");
  const [rankOrder, setRankOrder] = useState("most"); // 'most' | 'least'

  const fetchLiveCatalog = useCallback(async () => {
    setLoadingCatalog(true);
    setCatalogError(null);
    try {
      const response = await fetch(`${API_URL}/catalog/s-kaupat`);
      if (!response.ok) {
        throw new Error(`Server returned ${response.status}`);
      }
      const json = await response.json();
      if (Array.isArray(json.categories) && json.categories.length > 0) {
        setCategories(json.categories);
        setSelectedCategoryId((prev) => prev || json.categories[0].id);
      } else {
        setCatalogError("No categories returned from backend.");
      }
    } catch (err) {
      setCatalogError(`Could not load catalog: ${err.message}`);
    } finally {
      setLoadingCatalog(false);
    }
  }, []);

  useEffect(() => {
    fetchLiveCatalog();
  }, [fetchLiveCatalog]);

  const activeCategory = useMemo(
    () =>
      categories.find((cat) => cat.id === selectedCategoryId) ||
      categories[0] || { id: "", name: "", products: [] },
    [categories, selectedCategoryId],
  );

  const toggleProductSelection = (product, categoryName) => {
    setShopList((prev) => {
      if (prev[product.id]) {
        const updated = { ...prev };
        delete updated[product.id];
        return updated;
      }

      return {
        ...prev,
        [product.id]: {
          product,
          categoryName,
          checked: false,
        },
      };
    });
  };

  const toggleChecked = (productId) => {
    setShopList((prev) => ({
      ...prev,
      [productId]: {
        ...prev[productId],
        checked: !prev[productId].checked,
      },
    }));
  };

  const listItems = useMemo(() => Object.values(shopList), [shopList]);

  // Precompute every product's rank (1..N) across all 5 nutrition metrics
  const productRanksById = useMemo(() => {
    const rankMap = {};
    listItems.forEach((item) => {
      rankMap[item.product.id] = {};
    });

    RANK_METRICS.forEach(({ key }) => {
      const sortedForMetric = [...listItems].sort((a, b) => {
        const valA = a.product.nutritionPer100g?.[key] ?? 0;
        const valB = b.product.nutritionPer100g?.[key] ?? 0;
        return rankOrder === "most" ? valB - valA : valA - valB;
      });

      sortedForMetric.forEach((item, idx) => {
        rankMap[item.product.id][key] = idx + 1;
      });
    });

    return rankMap;
  }, [listItems, rankOrder]);

  const rankedListItems = useMemo(() => {
    return [...listItems].sort((a, b) => {
      const valA = a.product.nutritionPer100g?.[rankMetric] ?? 0;
      const valB = b.product.nutritionPer100g?.[rankMetric] ?? 0;
      return rankOrder === "most" ? valB - valA : valA - valB;
    });
  }, [listItems, rankMetric, rankOrder]);

  const activeMetricMeta = useMemo(
    () => RANK_METRICS.find((m) => m.key === rankMetric) || RANK_METRICS[0],
    [rankMetric],
  );

  const totalCount = listItems.length;

  const totalPrice = useMemo(
    () => listItems.reduce((sum, item) => sum + item.product.price, 0),
    [listItems],
  );

  const renderNutritionLine = (nutrition, isDimmed = false) => {
    if (!nutrition) return null;
    return (
      <Text
        style={[styles.nutritionMeta, isDimmed && styles.selectedProductMeta]}
      >
        100g: {nutrition.calories} kcal • P: {nutrition.protein}g • C:{" "}
        {nutrition.carbs}g • F: {nutrition.fat}g • Fiber: {nutrition.fiber}g
      </Text>
    );
  };

  const renderBrowseItem = ({ item }) => {
    const isSelected = Boolean(shopList[item.id]);
    return (
      <TouchableOpacity
        activeOpacity={0.7}
        style={[styles.productCard, isSelected && styles.selectedProductCard]}
        onPress={() => toggleProductSelection(item, activeCategory.name)}
      >
        <View style={styles.productInfo}>
          <Text
            style={[
              styles.productName,
              isSelected && styles.selectedProductText,
            ]}
          >
            {item.name}
          </Text>
          <Text
            style={[
              styles.productMeta,
              isSelected && styles.selectedProductMeta,
            ]}
          >
            {item.price.toFixed(2)} € • {item.unit}
          </Text>
          {renderNutritionLine(item.nutritionPer100g, isSelected)}
        </View>

        {isSelected && (
          <View style={styles.selectedBadge}>
            <Text style={styles.selectedBadgeText}>✓ Added</Text>
          </View>
        )}
      </TouchableOpacity>
    );
  };

  const renderRankedSummaryItem = ({ item, index }) => {
    const rank = index + 1;
    const isTopRank = rank === 1;
    const metricValue = item.product.nutritionPer100g?.[rankMetric] ?? 0;
    const allMetricRanks = productRanksById[item.product.id] || {};
    const otherMetricsSummary = RANK_METRICS.filter((m) => m.key !== rankMetric)
      .map((m) => `#${allMetricRanks[m.key] ?? "-"} ${m.label}`)
      .join(" • ");

    return (
      <TouchableOpacity
        style={[
          styles.productCard,
          isTopRank && styles.topRankCard,
          item.checked && styles.checkedCard,
        ]}
        onPress={() => toggleChecked(item.product.id)}
      >
        {/* Primary Rank Badge (#1, #2, ...) */}
        <View
          style={[
            styles.rankBadge,
            isTopRank ? styles.topRankBadge : styles.regularRankBadge,
          ]}
        >
          <Text
            style={[styles.rankBadgeText, isTopRank && styles.topRankBadgeText]}
          >
            #{rank}
          </Text>
        </View>

        <View style={styles.productInfo}>
          <View style={styles.badgeRow}>
            <Text style={styles.categoryBadge}>{item.categoryName}</Text>
            <View style={styles.metricPill}>
              <Text style={styles.metricPillText}>
                {activeMetricMeta.label}: {metricValue} {activeMetricMeta.unit}
              </Text>
            </View>
          </View>

          <Text
            style={[styles.productName, item.checked && styles.checkedText]}
          >
            {item.checked ? "✓ " : ""}
            {item.product.name}
          </Text>
          <Text style={styles.productMeta}>
            {item.product.price.toFixed(2)} € • {item.product.unit}
          </Text>
          {renderNutritionLine(item.product.nutritionPer100g, item.checked)}

          {/* Ranks across all other nutrient categories */}
          <Text
            style={[
              styles.otherRanksText,
              item.checked && styles.selectedProductMeta,
            ]}
          >
            Other ranks ({rankOrder === "most" ? "Most" : "Least"}):{" "}
            {otherMetricsSummary}
          </Text>
        </View>

        <TouchableOpacity
          style={styles.removeBtn}
          onPress={() =>
            toggleProductSelection(item.product, item.categoryName)
          }
        >
          <Text style={styles.removeBtnText}>Remove</Text>
        </TouchableOpacity>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      {/* Top Mode Switcher: Browse Categories vs. Ranked Shop List */}
      <View style={styles.tabBar}>
        <TouchableOpacity
          style={[styles.tab, viewMode === "browse" && styles.activeTab]}
          onPress={() => setViewMode("browse")}
        >
          <Text
            style={[
              styles.tabText,
              viewMode === "browse" && styles.activeTabText,
            ]}
          >
            Select Products
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tab, viewMode === "summary" && styles.activeTab]}
          onPress={() => setViewMode("summary")}
        >
          <Text
            style={[
              styles.tabText,
              viewMode === "summary" && styles.activeTabText,
            ]}
          >
            View List ({totalCount})
          </Text>
        </TouchableOpacity>
      </View>

      {viewMode === "browse" ? (
        <View style={styles.flexOne}>
          {/* Category Selector */}
          {categories.length > 0 && (
            <View style={styles.categoryWrapper}>
              <Text style={styles.sectionLabel}>
                S-kaupat: Maito, munat ja rasvat
              </Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.categoryScroll}
              >
                {categories.map((category) => {
                  const isSelected = category.id === activeCategory.id;
                  return (
                    <TouchableOpacity
                      key={category.id}
                      style={[
                        styles.categoryChip,
                        isSelected && styles.categoryChipSelected,
                      ]}
                      onPress={() => setSelectedCategoryId(category.id)}
                    >
                      <Text
                        style={[
                          styles.categoryChipText,
                          isSelected && styles.categoryChipTextSelected,
                        ]}
                      >
                        {category.name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>
          )}

          {/* Loading, Error/Retry, or Products under Selected Category */}
          {loadingCatalog ? (
            <ActivityIndicator
              size="large"
              color="#1E88E5"
              style={{ marginTop: 40 }}
            />
          ) : catalogError ? (
            <View style={styles.emptyState}>
              <Text style={styles.emptyTitle}>Failed to Load Catalog</Text>
              <Text style={styles.emptySub}>{catalogError}</Text>
              <TouchableOpacity
                style={styles.primaryButton}
                onPress={fetchLiveCatalog}
              >
                <Text style={styles.primaryButtonText}>Retry</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <FlatList
              data={activeCategory.products}
              keyExtractor={(item) => item.id}
              contentContainerStyle={styles.productList}
              renderItem={renderBrowseItem}
              ListEmptyComponent={
                <View style={styles.emptyState}>
                  <Text style={styles.emptySub}>
                    No products found in this category.
                  </Text>
                </View>
              }
            />
          )}

          {/* Bottom Action Bar to View Ranked List */}
          {totalCount > 0 && (
            <TouchableOpacity
              style={styles.bottomBar}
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
              <Text style={styles.emptyTitle}>Your shop list is empty</Text>
              <Text style={styles.emptySub}>
                Tap any product in "Select Products" to add it to your list.
              </Text>
              <TouchableOpacity
                style={styles.primaryButton}
                onPress={() => setViewMode("browse")}
              >
                <Text style={styles.primaryButtonText}>Browse Categories</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              {/* Ranking Filter Header: Nutrient Selector + Most/Least Toggle */}
              <View style={styles.rankControlPanel}>
                <View style={styles.rankHeaderRow}>
                  <Text style={styles.rankHeaderTitle}>Rank By</Text>

                  <View style={styles.orderToggleGroup}>
                    <TouchableOpacity
                      style={[
                        styles.orderToggleBtn,
                        rankOrder === "most" && styles.orderToggleBtnActive,
                      ]}
                      onPress={() => setRankOrder("most")}
                    >
                      <Text
                        style={[
                          styles.orderToggleText,
                          rankOrder === "most" && styles.orderToggleTextActive,
                        ]}
                      >
                        Most
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[
                        styles.orderToggleBtn,
                        rankOrder === "least" && styles.orderToggleBtnActive,
                      ]}
                      onPress={() => setRankOrder("least")}
                    >
                      <Text
                        style={[
                          styles.orderToggleText,
                          rankOrder === "least" && styles.orderToggleTextActive,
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
                  {RANK_METRICS.map((metric) => {
                    const isActive = metric.key === rankMetric;
                    return (
                      <TouchableOpacity
                        key={metric.key}
                        style={[
                          styles.metricChip,
                          isActive && styles.metricChipActive,
                        ]}
                        onPress={() => setRankMetric(metric.key)}
                      >
                        <Text
                          style={[
                            styles.metricChipText,
                            isActive && styles.metricChipTextActive,
                          ]}
                        >
                          {metric.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>

              {/* Ranked Product List */}
              <FlatList
                data={rankedListItems}
                keyExtractor={(item) => item.product.id}
                contentContainerStyle={styles.productList}
                renderItem={renderRankedSummaryItem}
              />

              {/* Summary Footer */}
              <View style={styles.summaryFooter}>
                <View>
                  <Text style={styles.totalLabel}>
                    Total ({totalCount} items)
                  </Text>
                  <Text style={styles.totalAmount}>
                    {totalPrice.toFixed(2)} €
                  </Text>
                </View>
                <TouchableOpacity
                  style={styles.clearBtn}
                  onPress={() => setShopList({})}
                >
                  <Text style={styles.clearBtnText}>Clear List</Text>
                </TouchableOpacity>
              </View>
            </>
          )}
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#F7F9FC" },
  flexOne: { flex: 1 },
  tabBar: {
    flexDirection: "row",
    backgroundColor: "#FFFFFF",
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
  },
  tab: {
    flex: 1,
    paddingVertical: 14,
    alignItems: "center",
    borderBottomWidth: 2,
    borderBottomColor: "transparent",
  },
  activeTab: { borderBottomColor: "#1E88E5" },
  tabText: { fontSize: 15, fontWeight: "600", color: "#64748B" },
  activeTabText: { color: "#1E88E5" },
  categoryWrapper: {
    backgroundColor: "#FFFFFF",
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: "600",
    color: "#64748B",
    paddingHorizontal: 16,
    marginBottom: 8,
  },
  categoryScroll: { paddingHorizontal: 12, gap: 8 },
  categoryChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: "#EEF2F6",
    marginHorizontal: 4,
  },
  categoryChipSelected: { backgroundColor: "#1E88E5" },
  categoryChipText: { fontSize: 13, fontWeight: "600", color: "#334155" },
  categoryChipTextSelected: { color: "#FFFFFF" },
  rankControlPanel: {
    backgroundColor: "#FFFFFF",
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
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
    color: "#1E293B",
  },
  orderToggleGroup: {
    flexDirection: "row",
    backgroundColor: "#EEF2F6",
    borderRadius: 8,
    padding: 3,
  },
  orderToggleBtn: {
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 6,
  },
  orderToggleBtnActive: {
    backgroundColor: "#1E88E5",
  },
  orderToggleText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#475569",
  },
  orderToggleTextActive: {
    color: "#FFFFFF",
  },
  metricScroll: {
    paddingHorizontal: 12,
  },
  metricChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 18,
    backgroundColor: "#F1F5F9",
    marginHorizontal: 4,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  metricChipActive: {
    backgroundColor: "#E0F2FE",
    borderColor: "#1E88E5",
  },
  metricChipText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#475569",
  },
  metricChipTextActive: {
    color: "#0369A1",
    fontWeight: "700",
  },
  productList: { padding: 16, paddingBottom: 90 },
  productCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#FFFFFF",
    padding: 14,
    borderRadius: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  topRankCard: {
    borderColor: "#1E88E5",
    borderWidth: 1.5,
    backgroundColor: "#F8FBFF",
  },
  rankBadge: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  topRankBadge: {
    backgroundColor: "#1E88E5",
  },
  regularRankBadge: {
    backgroundColor: "#E2E8F0",
  },
  rankBadgeText: {
    fontSize: 13,
    fontWeight: "800",
    color: "#334155",
  },
  topRankBadgeText: {
    color: "#FFFFFF",
  },
  badgeRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 3,
  },
  metricPill: {
    backgroundColor: "#E0F2FE",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  metricPillText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#0369A1",
  },
  selectedProductCard: {
    backgroundColor: "#E9EEF5",
    borderColor: "#CBD5E1",
    opacity: 0.42,
  },
  selectedProductText: {
    color: "#64748B",
  },
  selectedProductMeta: {
    color: "#94A3B8",
  },
  selectedBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: "#CBD5E1",
  },
  selectedBadgeText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#334155",
  },
  checkedCard: { backgroundColor: "#F1F5F9", opacity: 0.5 },
  productInfo: { flex: 1, paddingRight: 10 },
  categoryBadge: {
    fontSize: 11,
    fontWeight: "700",
    color: "#64748B",
  },
  productName: { fontSize: 15, fontWeight: "600", color: "#1E293B" },
  checkedText: { textDecorationLine: "line-through", color: "#64748B" },
  productMeta: { fontSize: 13, color: "#64748B", marginTop: 4 },
  nutritionMeta: {
    fontSize: 12,
    color: "#475569",
    marginTop: 4,
  },
  otherRanksText: {
    fontSize: 11.5,
    fontWeight: "600",
    color: "#0369A1",
    marginTop: 5,
  },
  removeBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: "#F1F5F9",
  },
  removeBtnText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#64748B",
  },
  bottomBar: {
    position: "absolute",
    bottom: 16,
    left: 16,
    right: 16,
    backgroundColor: "#1E88E5",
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
  emptyTitle: { fontSize: 18, fontWeight: "700", color: "#1E293B" },
  emptySub: {
    fontSize: 14,
    color: "#64748B",
    textAlign: "center",
    marginTop: 6,
    marginBottom: 20,
  },
  primaryButton: {
    backgroundColor: "#1E88E5",
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 10,
  },
  primaryButtonText: { color: "#FFFFFF", fontWeight: "700", fontSize: 15 },
  summaryFooter: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 16,
    backgroundColor: "#FFFFFF",
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
  },
  totalLabel: { fontSize: 13, color: "#64748B" },
  totalAmount: { fontSize: 20, fontWeight: "700", color: "#1E293B" },
  clearBtn: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
    backgroundColor: "#FEE2E2",
  },
  clearBtnText: { color: "#DC2626", fontWeight: "700", fontSize: 14 },
});
