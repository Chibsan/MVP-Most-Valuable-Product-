import React from "react";
import { Modal, Pressable, StyleSheet, Text, TouchableOpacity } from "react-native";
import { METRIC_OPTIONS } from "../constants/metrics";

/**
 * Header button that opens the shared Default Ranking Mode modal.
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
 * Shared modal for choosing the default ranking metric across screens.
 */
export default function DefaultMetricModal({
  visible,
  defaultMetricKey,
  onSelect,
  onClose,
  theme,
}) {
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
            Default Ranking Mode
          </Text>
          <Text style={[styles.modalSubtitle, { color: theme.textSecondary }]}>
            Choose which metric is selected by default when opening Product Ranking and Shop List.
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
                onPress={() => onSelect(opt)}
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
            onPress={onClose}
          >
            <Text style={[styles.modalCloseText, { color: theme.textSecondary }]}>
              Close
            </Text>
          </TouchableOpacity>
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
    maxWidth: 360,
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
  },
  modalOption: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 8,
  },
  modalOptionText: {
    fontSize: 15,
    fontWeight: "500",
  },
  modalRadio: {
    fontSize: 16,
    fontWeight: "700",
  },
  modalCloseBtn: {
    marginTop: 6,
    paddingVertical: 11,
    borderRadius: 10,
    alignItems: "center",
  },
  modalCloseText: {
    fontSize: 14,
    fontWeight: "600",
  },
});
