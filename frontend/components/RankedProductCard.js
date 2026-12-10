import React from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { METRIC_ORDER, METRIC_SHORT_LABELS } from "../constants/metrics";
import { formatMetricValue, getReliableMetricValue } from "../utils/ranking";
import ProductThumbnail from "./ProductThumbnail";

/**
 * Shared ranked product card used across both "Select Products" and "View List" tabs.
 */
export default function RankedProductCard({
  product,
  itemKey,
  activeMetricMeta,
  ranksByMetric,
  theme,
  onPress,
  categoryLabel,
  showBrand = false,
  rightAccessory = null,
  isChecked = false,
  isAdded = false,
}) {
  const rankMetric = activeMetricMeta.metric;
  const primaryRank = ranksByMetric[rankMetric]?.[itemKey] ?? null;
  const isRanked = primaryRank !== null;
  const isTopRank = primaryRank === 1;
  const metricValue = getReliableMetricValue(product, rankMetric);
  const metricUnit =
    product?.metrics?.[rankMetric]?.unit ||
    (rankMetric === "price" ? "€/100g" : "");

  const hasPkg = product?.price_eur !== null && product?.price_eur !== undefined;
  const hasPer100 =
    product?.price_per_100g !== null && product?.price_per_100g !== undefined;

  return (
    <TouchableOpacity
      activeOpacity={0.75}
      style={[
        styles.card,
        {
          backgroundColor: theme.surface,
          borderColor: theme.border,
        },
        isTopRank && {
          borderColor: theme.primary,
          borderWidth: 1.5,
          backgroundColor: theme.surfaceAccent,
        },
        isAdded &&
          !isTopRank && {
            backgroundColor: theme.surfaceElevated,
            borderColor: theme.borderAccent,
          },
        isAdded && { opacity: 0.85 },
        isChecked && {
          backgroundColor: theme.surfaceMuted,
          opacity: 0.55,
        },
      ]}
      onPress={onPress}
    >
      <View style={styles.topRow}>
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
          <ProductThumbnail uri={product?.image_url} theme={theme} size={46} />
        </View>

        <View style={styles.productInfo}>
          <View style={styles.badgeRow}>
            {categoryLabel ? (
              <Text style={[styles.categoryBadge, { color: theme.textMuted }]}>
                {categoryLabel}
              </Text>
            ) : null}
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
              isChecked && {
                textDecorationLine: "line-through",
                color: theme.textMuted,
              },
            ]}
            numberOfLines={2}
          >
            {isChecked ? "✓ " : ""}
            {product?.name || `Product ${product?.barcode}`}
          </Text>

          {showBrand && product?.brand ? (
            <Text style={[styles.productBrand, { color: theme.textMuted }]}>
              {product.brand}
            </Text>
          ) : null}

          {(hasPkg || hasPer100) && (
            <Text style={[styles.productMeta, { color: theme.textSecondary }]}>
              {hasPkg ? `€${Number(product.price_eur).toFixed(2)}` : ""}
              {hasPkg && hasPer100 ? " • " : ""}
              {hasPer100
                ? `€${Number(product.price_per_100g).toFixed(2)} / 100g`
                : ""}
            </Text>
          )}
        </View>

        {rightAccessory}
      </View>

      {product?.metrics && (
        <View style={[styles.metricsRow, { borderColor: theme.border }]}>
          {METRIC_ORDER.map((mKey) => {
            if (mKey === rankMetric) return null;
            const mRank = ranksByMetric[mKey]?.[itemKey] ?? null;
            const mVal = getReliableMetricValue(product, mKey);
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
                  <Text style={[styles.miniLabel, { color: theme.textMuted }]}>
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
}

const styles = StyleSheet.create({
  card: {
    padding: 12,
    borderRadius: 12,
    marginBottom: 10,
    borderWidth: 1,
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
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
  thumbWrapper: {
    marginRight: 10,
  },
  productInfo: {
    flex: 1,
    paddingRight: 8,
  },
  badgeRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 3,
  },
  categoryBadge: {
    fontSize: 11,
    fontWeight: "700",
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
  productName: {
    fontSize: 15,
    fontWeight: "600",
  },
  productBrand: {
    fontSize: 12,
    marginTop: 1,
  },
  productMeta: {
    fontSize: 12.5,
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
  miniLabel: {
    fontSize: 10,
    fontWeight: "600",
  },
  miniRank: {
    fontSize: 10,
    fontWeight: "700",
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 4,
  },
  miniVal: {
    fontSize: 12,
    fontWeight: "600",
    marginTop: 2,
  },
});
