import React, { useState, useEffect, useLayoutEffect } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  ScrollView,
  Modal,
  Pressable,
} from "react-native";
import { useIsFocused } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { API_URL } from "../config";
import {
  METRIC_OPTIONS,
  METRIC_ORDER,
  METRIC_SHORT_LABELS,
  getDefaultMetricOption,
  getSavedDefaultMetricKey,
  saveDefaultMetricKey,
} from "../constants/metrics";
import { useAppTheme } from "../constants/theme";

const CATEGORY_OPTIONS = [
  { label: "All Items", value: "all" },
  { label: "Meat", value: "meat" },
  { label: "Cheese", value: "cheese" },
  { label: "Dairy", value: "dairy" },
  { label: "Bakery", value: "bakery" },
  { label: "Snacks", value: "snacks" },
  { label: "Drinks", value: "drinks" },
];

export default function RankingScreen({ navigation }) {
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeMetric, setActiveMetric] = useState(() => getDefaultMetricOption());
  const [defaultMetricKey, setDefaultMetricKey] = useState(() => getSavedDefaultMetricKey());
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [activeCategory, setActiveCategory] = useState("all");
  const isFocused = useIsFocused();

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <TouchableOpacity
          onPress={() => setSettingsVisible(true)}
          style={[
            styles.headerSettingsBtn,
            {
              backgroundColor: theme.surfaceElevated,
              borderColor: theme.border,
            },
          ]}
          accessibilityLabel="Default ranking settings"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Text style={[styles.headerSettingsIcon, { color: theme.text }]}>
            {"\u2699\uFE0E"} Default
          </Text>
        </TouchableOpacity>
      ),
    });
  }, [navigation, theme]);

  useEffect(() => {
    if (isFocused) {
      fetchRanking(activeMetric, activeCategory);
    }
  }, [isFocused, activeMetric, activeCategory]);

  const fetchRanking = async (metricOption = activeMetric, categoryFilter = activeCategory) => {
    setLoading(true);
    try {
      const catParam = categoryFilter !== "all" ? `&category=${categoryFilter}` : "";
      const url = `${API_URL}/products/ranking?metric=${metricOption.metric}&direction=${metricOption.direction}${catParam}`;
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
    setActiveMetric(opt);
  };

  const handleCategorySelect = (cat) => {
    setActiveCategory(cat.value);
  };

  const handleSelectDefaultMetric = (opt) => {
    saveDefaultMetricKey(opt.metric);
    setDefaultMetricKey(opt.metric);
    setActiveMetric(opt);
    setSettingsVisible(false);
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
              {primaryVal !== null ? `${primaryVal}` : "N/A"}
            </Text>
            <Text style={[styles.primaryUnit, { color: theme.textMuted }]}>
              {primaryUnit}
            </Text>
          </View>
        </View>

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
                    {mData.value !== null && mData.value !== undefined ? `${mData.value}` : "-"}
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
          {METRIC_OPTIONS.map((opt) => {
            const isActive =
              opt.metric === activeMetric.metric && opt.direction === activeMetric.direction;
            return (
              <TouchableOpacity
                key={`${opt.metric}-${opt.direction}`}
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
          {CATEGORY_OPTIONS.map((cat) => {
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
                  {cat.label}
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
      <Modal
        visible={settingsVisible}
        transparent
        statusBarTranslucent
        navigationBarTranslucent
        animationType="fade"
        onRequestClose={() => setSettingsVisible(false)}
      >
        <Pressable
          style={[styles.modalBackdrop, { backgroundColor: theme.modalBackdrop }]}
          onPress={() => setSettingsVisible(false)}
        >
          <Pressable
            style={[styles.modalCard, { backgroundColor: theme.surface }]}
            onPress={() => {}}
          >
            <Text style={[styles.modalTitle, { color: theme.text }]}>
              Default Ranking Mode
            </Text>
            <Text style={[styles.modalSubtitle, { color: theme.textSecondary }]}>
              Choose which nutrient is selected by default when opening Product Ranking.
            </Text>

            {METRIC_OPTIONS.map((opt) => {
              const isSelected = opt.metric === defaultMetricKey;
              return (
                <TouchableOpacity
                  key={opt.metric}
                  style={[
                    styles.modalOption,
                    {
                      borderColor: theme.border,
                      backgroundColor: theme.surfaceElevated,
                    },
                    isSelected && {
                      borderColor: theme.primary,
                      backgroundColor: theme.surfaceAccent,
                    },
                  ]}
                  onPress={() => handleSelectDefaultMetric(opt)}
                >
                  <Text
                    style={[
                      styles.modalOptionText,
                      { color: theme.text },
                      isSelected && { color: theme.primary, fontWeight: "700" },
                    ]}
                  >
                    {opt.label}
                  </Text>
                  <Text style={[styles.modalRadio, { color: theme.primary }]}>
                    {isSelected ? "●" : "○"}
                  </Text>
                </TouchableOpacity>
              );
            })}

            <TouchableOpacity
              style={[styles.modalCloseBtn, { backgroundColor: theme.surfaceMuted }]}
              onPress={() => setSettingsVisible(false)}
            >
              <Text style={[styles.modalCloseText, { color: theme.textSecondary }]}>
                Close
              </Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>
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
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderColor: "#f0f2f5",
    gap: 8,
  },
  miniMetric: {
    flex: 1,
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
  headerSettingsBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
  },
  headerSettingsIcon: {
    fontSize: 13,
    fontWeight: "600",
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  modalCard: {
    width: "100%",
    maxWidth: 360,
    backgroundColor: "#ffffff",
    borderRadius: 14,
    padding: 18,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 6,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#1c1e21",
    marginBottom: 4,
  },
  modalSubtitle: {
    fontSize: 13,
    color: "#606770",
    marginBottom: 14,
  },
  modalOption: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#e4e6eb",
    marginBottom: 8,
    backgroundColor: "#fafbfc",
  },
  modalOptionSelected: {
    borderColor: "#4A90E2",
    backgroundColor: "#eef6ff",
  },
  modalOptionText: {
    fontSize: 15,
    fontWeight: "500",
    color: "#333",
  },
  modalOptionTextSelected: {
    color: "#4A90E2",
    fontWeight: "700",
  },
  modalRadio: {
    fontSize: 16,
    color: "#4A90E2",
  },
  modalCloseBtn: {
    marginTop: 6,
    paddingVertical: 10,
    alignItems: "center",
    borderRadius: 8,
    backgroundColor: "#f0f2f5",
  },
  modalCloseText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#4b4f56",
  },
});
