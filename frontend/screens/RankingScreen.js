import React, { useState, useEffect, useLayoutEffect, useMemo } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  ScrollView,
} from "react-native";
import { useIsFocused } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { API_URL } from "../config";
import {
  METRIC_ORDER,
  METRIC_SHORT_LABELS,
  serializeDirectionsParam,
  useRankingPreferences,
} from "../constants/metrics";
import { RANKING_CATEGORY_OPTIONS } from "../constants/categories";
import { useAppTheme } from "../constants/theme";
import ProductThumbnail from "../components/ProductThumbnail";
import DefaultMetricModal, { DefaultMetricHeaderButton } from "../components/DefaultMetricModal";

export default function RankingScreen({ navigation }) {
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();
  const { defaultMetricKey, metricDirections, metricOptions } = useRankingPreferences();
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeMetricKey, setActiveMetricKey] = useState(() => defaultMetricKey);
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [activeCategory, setActiveCategory] = useState("all");
  const [categoryCounts, setCategoryCounts] = useState({});
  const isFocused = useIsFocused();

  const activeMetric = useMemo(
    () => metricOptions.find((o) => o.metric === activeMetricKey) || metricOptions[0],
    [metricOptions, activeMetricKey]
  );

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
      fetchRanking(activeMetric, activeCategory, metricDirections);
      fetchCategoryCounts();
    }
  }, [isFocused, activeMetric, activeCategory, metricDirections]);

  const fetchCategoryCounts = async () => {
    try {
      const response = await fetch(`${API_URL}/catalog/categories`);
      if (response.ok) {
        const data = await response.json();
        const counts = {};
        let total = 0;
        for (const cat of data.categories || []) {
          counts[cat.key] = cat.product_count || 0;
          total += cat.product_count || 0;
        }
        counts.all = total;
        setCategoryCounts(counts);
      }
    } catch {
      // Non-blocking: category counts are an enhancement
    }
  };

  const fetchRanking = async (
    metricOption = activeMetric,
    categoryFilter = activeCategory,
    directions = metricDirections
  ) => {
    setLoading(true);
    try {
      const catParam = categoryFilter !== "all" ? `&category=${categoryFilter}` : "";
      const dirParam = encodeURIComponent(serializeDirectionsParam(directions));
      const url = `${API_URL}/products/ranking?metric=${metricOption.metric}&direction=${metricOption.direction}&directions=${dirParam}${catParam}`;
      const response = await fetch(url);
      if (response.ok) {
        const data = await response.json();
        setProducts(data);
      } else {
        console.error("Failed to fetch rankings, status:", response.status);
      }
    } catch (error) {
      console.error("Error fetching rankings:", error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const handleMetricSelect = (opt) => {
    setActiveMetricKey(opt.metric);
  };

  const handleCategorySelect = (cat) => {
    setActiveCategory(cat.value);
  };

  const handleSelectDefaultMetric = (metricKey) => {
    setActiveMetricKey(metricKey);
  };

  const renderItem = ({ item }) => {
    const isRanked = item.rank !== null && item.rank !== undefined;
    const primaryVal = item.primary_value;
    const primaryUnit = item.metrics?.[item.primary_metric]?.unit || "";

    return (
      <View style={[styles.card, { backgroundColor: theme.surface }]}>
        <View style={styles.cardHeader}>
          <View
            style={[
              styles.rankBadge,
              { backgroundColor: isRanked ? theme.primarySoft : theme.surfaceMuted },
            ]}
          >
            <Text
              style={[
                styles.rankText,
                { color: isRanked ? theme.primary : theme.textMuted },
              ]}
            >
              {isRanked ? `#${item.rank}` : "N/R"}
            </Text>
          </View>

          <View style={styles.thumbWrapper}>
            <ProductThumbnail uri={item.image_url} theme={theme} size={48} />
          </View>

          <View style={styles.headerInfo}>
            <Text style={[styles.productName, { color: theme.text }]} numberOfLines={2}>
              {item.name || `Product ${item.barcode}`}
            </Text>
            {item.brand && (
              <Text style={[styles.productBrand, { color: theme.textSecondary }]}>
                {item.brand}
              </Text>
            )}
          </View>

          <View style={styles.primaryValueContainer}>
            <Text style={[styles.primaryValue, { color: theme.text }]}>
              {primaryVal !== null
                ? item.primary_metric === "price"
                  ? `€${Number(primaryVal).toFixed(2)}`
                  : `${primaryVal}`
                : "N/A"}
            </Text>
            <Text style={[styles.primaryUnit, { color: theme.textMuted }]}>
              {primaryUnit}
            </Text>
          </View>
        </View>

        {item.price_eur !== null && item.price_eur !== undefined && (
          <View style={styles.priceMetaRow}>
            <Text style={[styles.priceMetaText, { color: theme.textSecondary }]}>
              Package: €{Number(item.price_eur).toFixed(2)}
              {item.price_per_100g !== null && item.price_per_100g !== undefined
                ? ` • €${Number(item.price_per_100g).toFixed(2)} / 100g`
                : ""}
            </Text>
          </View>
        )}

        {item.metrics && (
          <View style={[styles.metricsRow, { borderColor: theme.border }]}>
            {METRIC_ORDER.map((mKey) => {
              if (mKey === item.primary_metric) return null;
              const mData = item.metrics[mKey];
              if (!mData) return null;
              const hasRank = mData.rank !== null && mData.rank !== undefined;
              return (
                <View
                  key={mKey}
                  style={[styles.miniMetric, { backgroundColor: theme.surfaceElevated }]}
                >
                  <View style={styles.miniTopRow}>
                    <Text style={[styles.miniLabel, { color: theme.textMuted }]}>
                      {METRIC_SHORT_LABELS[mKey] || mKey.slice(0, 4)}
                    </Text>
                    <Text
                      style={[
                        styles.miniRank,
                        { color: theme.primary, backgroundColor: theme.primarySoft },
                        !hasRank && {
                          color: theme.textMuted,
                          backgroundColor: theme.surfaceMuted,
                        },
                      ]}
                    >
                      {hasRank ? `#${mData.rank}` : "N/R"}
                    </Text>
                  </View>
                  <Text style={[styles.miniVal, { color: theme.text }]}>
                    {mData.value !== null && mData.value !== undefined
                      ? mKey === "price"
                        ? `€${Number(mData.value).toFixed(2)}`
                        : `${mData.value}`
                      : "-"}
                  </Text>
                </View>
              );
            })}
          </View>
        )}

        <View style={styles.footerRow}>
          <Text style={[styles.barcodeText, { color: theme.textMuted }]}>
            Barcode: {item.barcode}
          </Text>
          <Text
            style={[
              styles.categoryBadge,
              { color: theme.primary, backgroundColor: theme.surfaceAccent },
            ]}
          >
            {item.category.toUpperCase()}
          </Text>
        </View>
      </View>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {/* Metric Selector Tabs */}
      <View
        style={[
          styles.metricBar,
          { backgroundColor: theme.surface, borderColor: theme.border },
        ]}
      >
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          {metricOptions.map((opt) => {
            const isActive = opt.metric === activeMetric.metric;
            return (
              <TouchableOpacity
                key={opt.metric}
                style={[
                  styles.chip,
                  { backgroundColor: theme.surfaceMuted },
                  isActive && { backgroundColor: theme.primary },
                ]}
                onPress={() => handleMetricSelect(opt)}
              >
                <Text
                  style={[
                    styles.chipText,
                    { color: theme.textSecondary },
                    isActive && styles.activeChipText,
                  ]}
                >
                  {opt.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* Category Filter Tabs */}
      <View
        style={[
          styles.categoryBar,
          { backgroundColor: theme.surfaceElevated, borderColor: theme.border },
        ]}
      >
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          {RANKING_CATEGORY_OPTIONS.map((cat) => {
            const isActive = cat.value === activeCategory;
            return (
              <TouchableOpacity
                key={cat.value}
                style={[
                  styles.categoryChip,
                  { backgroundColor: theme.surface, borderColor: theme.border },
                  isActive && {
                    backgroundColor: theme.categoryActiveBg,
                    borderColor: theme.categoryActiveBg,
                  },
                ]}
                onPress={() => handleCategorySelect(cat)}
              >
                <Text
                  style={[
                    styles.categoryChipText,
                    { color: theme.textSecondary },
                    isActive && styles.activeCategoryChipText,
                  ]}
                >
                  {categoryCounts[cat.value] !== undefined
                    ? `${cat.label} (${categoryCounts[cat.value]})`
                    : cat.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* Main List */}
      {loading && !refreshing ? (
        <ActivityIndicator size="large" color={theme.primary} style={styles.loader} />
      ) : (
        <FlatList
          data={products}
          keyExtractor={(item) => item.id.toString()}
          renderItem={renderItem}
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            fetchRanking(activeMetric, activeCategory);
          }}
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: Math.max(88, insets.bottom + 84) },
          ]}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Text style={[styles.emptyTitle, { color: theme.text }]}>
                No products scanned yet
              </Text>
              <Text style={[styles.emptySubtitle, { color: theme.textMuted }]}>
                Scan your first grocery barcode to see its nutritional ranking!
              </Text>
            </View>
          }
        />
      )}

      {/* Bottom CTA Button */}
      <TouchableOpacity
        style={[
          styles.scanButton,
          {
            backgroundColor: theme.primary,
            bottom: Math.max(16, insets.bottom + 12),
          },
        ]}
        onPress={() => navigation.navigate("Scan")}
      >
        <Text style={styles.scanButtonText}>Scan Another Product</Text>
      </TouchableOpacity>

      {/* Default Ranking Mode Settings Modal */}
      <DefaultMetricModal
        visible={settingsVisible}
        onSelectDefaultMetric={handleSelectDefaultMetric}
        onClose={() => setSettingsVisible(false)}
        theme={theme}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#f5f6f8" },
  metricBar: {
    backgroundColor: "#ffffff",
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
    borderColor: "#e4e6eb",
  },
  categoryBar: {
    backgroundColor: "#fafbfc",
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
    borderColor: "#e4e6eb",
  },
  categoryChip: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "#e1e4e8",
    marginHorizontal: 3,
  },
  activeCategoryChip: {
    backgroundColor: "#24292e",
    borderColor: "#24292e",
  },
  categoryChipText: {
    fontSize: 12,
    fontWeight: "500",
    color: "#586069",
  },
  activeCategoryChipText: {
    color: "#ffffff",
    fontWeight: "600",
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: "#f0f2f5",
    marginHorizontal: 4,
  },
  activeChip: {
    backgroundColor: "#4A90E2",
  },
  chipText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#4b4f56",
  },
  activeChipText: {
    color: "#ffffff",
  },
  loader: { flex: 1, justifyContent: "center", alignItems: "center" },
  listContent: { padding: 12, paddingBottom: 80 },
  card: {
    backgroundColor: "#ffffff",
    borderRadius: 10,
    padding: 14,
    marginBottom: 10,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 2,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
  },
  rankBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#e8f2ff",
    justifyContent: "center",
    alignItems: "center",
    marginRight: 10,
  },
  unrankedBadge: {
    backgroundColor: "#f0f0f0",
  },
  rankText: {
    fontSize: 15,
    fontWeight: "bold",
    color: "#4A90E2",
  },
  thumbWrapper: {
    marginRight: 10,
  },
  headerInfo: { flex: 1 },
  productName: {
    fontSize: 15,
    fontWeight: "700",
    color: "#1c1e21",
  },
  productBrand: {
    fontSize: 12,
    color: "#606770",
    marginTop: 2,
  },
  primaryValueContainer: {
    alignItems: "flex-end",
    marginLeft: 8,
  },
  primaryValue: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#1c1e21",
  },
  primaryUnit: {
    fontSize: 11,
    color: "#8a8d91",
  },
  metricsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderColor: "#f0f2f5",
    gap: 6,
  },
  priceMetaRow: {
    marginTop: 6,
  },
  priceMetaText: {
    fontSize: 12,
    fontWeight: "600",
  },
  miniMetric: {
    flexGrow: 1,
    minWidth: 58,
    backgroundColor: "#f8f9fa",
    paddingVertical: 5,
    paddingHorizontal: 4,
    borderRadius: 6,
    alignItems: "center",
  },
  miniTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginBottom: 2,
  },
  miniLabel: {
    fontSize: 10,
    color: "#8a8d91",
    textTransform: "uppercase",
    fontWeight: "600",
  },
  miniRank: {
    fontSize: 10,
    fontWeight: "bold",
    color: "#4A90E2",
    backgroundColor: "#e8f2ff",
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 4,
  },
  miniRankMuted: {
    color: "#8a8d91",
    backgroundColor: "#eceef1",
  },
  miniVal: {
    fontSize: 12,
    fontWeight: "600",
    color: "#333",
  },
  footerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 8,
  },
  barcodeText: {
    fontSize: 11,
    color: "#999",
  },
  categoryBadge: {
    fontSize: 10,
    fontWeight: "bold",
    color: "#4A90E2",
    backgroundColor: "#eef6ff",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  emptyContainer: {
    alignItems: "center",
    justifyContent: "center",
    marginTop: 60,
    paddingHorizontal: 20,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#333",
  },
  emptySubtitle: {
    fontSize: 14,
    color: "#888",
    textAlign: "center",
    marginTop: 6,
  },
  scanButton: {
    position: "absolute",
    bottom: 16,
    left: 16,
    right: 16,
    backgroundColor: "#4A90E2",
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 4,
  },
  scanButtonText: {
    color: "#ffffff",
    fontSize: 16,
    fontWeight: "bold",
  },
});
