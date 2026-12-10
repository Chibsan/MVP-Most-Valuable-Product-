import React from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { DEFAULT_METRIC_KEY, useRankingPreferences } from "../constants/metrics";

/**
 * Header button that opens the shared Default Ranking Settings modal.
 */
export function DefaultMetricHeaderButton({ onPress, theme }) {
  return (
    <TouchableOpacity
      onPress={onPress}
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
  );
}

/**
 * Shared modal for choosing the default ranking metric and per-metric Most/Least preferences.
 */
export default function DefaultMetricModal({
  visible,
  onSelectDefaultMetric,
  onClose,
  theme,
}) {
  const {
    defaultMetricKey,
    metricOptions,
    setDefaultMetricKey,
    setMetricDirection,
    resetPreferences,
  } = useRankingPreferences();

  const handleSelectMetric = (metricKey) => {
    setDefaultMetricKey(metricKey);
    if (onSelectDefaultMetric) {
      onSelectDefaultMetric(metricKey);
    }
  };

  const handleReset = () => {
    resetPreferences();
    if (onSelectDefaultMetric) {
      onSelectDefaultMetric(DEFAULT_METRIC_KEY);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable
        style={[styles.modalBackdrop, { backgroundColor: theme.modalBackdrop }]}
        onPress={onClose}
      >
        <Pressable
          style={[styles.modalCard, { backgroundColor: theme.surface }]}
          onPress={() => {}}
        >
          <Text style={[styles.modalTitle, { color: theme.text }]}>
            Default Ranking Settings
          </Text>
          <Text style={[styles.modalSubtitle, { color: theme.textSecondary }]}>
            Pick your default metric and choose Most or Least for each value across Scan Products and Shop List.
          </Text>

          <ScrollView style={styles.optionsList} bounces={false}>
            {metricOptions.map((opt) => {
              const isSelected = opt.metric === defaultMetricKey;
              return (
                <View
                  key={opt.metric}
                  style={[
                    styles.modalOptionRow,
                    {
                      borderColor: theme.border,
                      backgroundColor: theme.surfaceElevated,
                    },
                    isSelected && {
                      borderColor: theme.primary,
                      backgroundColor: theme.surfaceAccent,
                    },
                  ]}
                >
                  <TouchableOpacity
                    style={styles.metricSelectArea}
                    onPress={() => handleSelectMetric(opt.metric)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: isSelected }}
                    accessibilityLabel={`Set ${opt.name} as default ranking metric`}
                  >
                    <Text
                      style={[
                        styles.modalRadio,
                        { color: isSelected ? theme.primary : theme.textMuted },
                      ]}
                    >
                      {isSelected ? "●" : "○"}
                    </Text>
                    <View style={styles.metricNameWrap}>
                      <Text
                        style={[
                          styles.modalOptionText,
                          { color: theme.text },
                          isSelected && { color: theme.primary, fontWeight: "700" },
                        ]}
                      >
                        {opt.name}
                      </Text>
                      {isSelected && (
                        <Text style={[styles.defaultBadge, { color: theme.primary }]}>
                          Default
                        </Text>
                      )}
                    </View>
                  </TouchableOpacity>

                  <View
                    style={[
                      styles.directionGroup,
                      { backgroundColor: theme.surfaceMuted },
                    ]}
                  >
                    {["most", "least"].map((dir) => {
                      const active = opt.direction === dir;
                      return (
                        <TouchableOpacity
                          key={dir}
                          style={[
                            styles.directionBtn,
                            active && { backgroundColor: theme.primary },
                          ]}
                          onPress={() => setMetricDirection(opt.metric, dir)}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                          accessibilityLabel={`${dir === "most" ? "Most" : "Least"} ${opt.name}`}
                        >
                          <Text
                            style={[
                              styles.directionBtnText,
                              { color: theme.textSecondary },
                              active && styles.directionBtnTextActive,
                            ]}
                          >
                            {dir === "most" ? "Most" : "Least"}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              );
            })}
          </ScrollView>

          <View style={styles.footerRow}>
            <TouchableOpacity
              style={[styles.resetBtn, { backgroundColor: theme.surfaceMuted }]}
              onPress={handleReset}
            >
              <Text style={[styles.resetText, { color: theme.textSecondary }]}>
                Reset
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.doneBtn, { backgroundColor: theme.primary }]}
              onPress={onClose}
            >
              <Text style={styles.doneText}>Done</Text>
            </TouchableOpacity>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  headerSettingsBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 16,
    borderWidth: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  headerSettingsIcon: {
    fontSize: 13,
    fontWeight: "600",
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  modalCard: {
    width: "100%",
    maxWidth: 390,
    maxHeight: "85%",
    borderRadius: 14,
    padding: 18,
    elevation: 6,
    shadowColor: "#000",
    shadowOpacity: 0.15,
    shadowOffset: { width: 0, height: 4 },
    shadowRadius: 10,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: "700",
    marginBottom: 4,
  },
  modalSubtitle: {
    fontSize: 13,
    marginBottom: 14,
    lineHeight: 18,
  },
  optionsList: {
    flexGrow: 0,
  },
  modalOptionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 8,
    paddingLeft: 12,
    paddingRight: 8,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 8,
    gap: 8,
  },
  metricSelectArea: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 4,
    gap: 10,
  },
  modalRadio: {
    fontSize: 16,
    fontWeight: "700",
  },
  metricNameWrap: {
    flex: 1,
  },
  modalOptionText: {
    fontSize: 15,
    fontWeight: "500",
  },
  defaultBadge: {
    fontSize: 10,
    fontWeight: "700",
    textTransform: "uppercase",
    marginTop: 1,
  },
  directionGroup: {
    flexDirection: "row",
    borderRadius: 8,
    padding: 3,
  },
  directionBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  directionBtnText: {
    fontSize: 12,
    fontWeight: "600",
  },
  directionBtnTextActive: {
    color: "#ffffff",
    fontWeight: "700",
  },
  footerRow: {
    flexDirection: "row",
    gap: 8,
    marginTop: 8,
  },
  resetBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 10,
    alignItems: "center",
  },
  resetText: {
    fontSize: 14,
    fontWeight: "600",
  },
  doneBtn: {
    flex: 2,
    paddingVertical: 11,
    borderRadius: 10,
    alignItems: "center",
  },
  doneText: {
    color: "#ffffff",
    fontSize: 14,
    fontWeight: "700",
  },
});
