import React, { useState, useEffect, useLayoutEffect, useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  ScrollView,
  Platform,
  Modal,
  Pressable,
} from "react-native";
import { CameraView, Camera } from "expo-camera";

import { API_URL } from "../config";
import { SCAN_CATEGORY_OPTIONS } from "../constants/categories";
import {
  METRIC_ORDER,
  METRIC_SHORT_LABELS,
  serializeDirectionsParam,
  useRankingPreferences,
} from "../constants/metrics";
import { useAppTheme } from "../constants/theme";
import ProductThumbnail from "../components/ProductThumbnail";
import DefaultMetricModal, {
  DefaultMetricHeaderButton,
} from "../components/DefaultMetricModal";

export default function ScanScreen({ navigation }) {
  const theme = useAppTheme();
  const { defaultMetricKey, metricDirections } = useRankingPreferences();
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [hasPermission, setHasPermission] = useState(null);
  const [scanned, setScanned] = useState(false);
  const [loading, setLoading] = useState(false);
  const [category, setCategory] = useState("auto");
  const [categoryModalVisible, setCategoryModalVisible] = useState(false);
  const [scannedBarcode, setScannedBarcode] = useState(null);
  const [scannedProduct, setScannedProduct] = useState(null);
  const [errorMsg, setErrorMsg] = useState(null);
  const [manualBarcode, setManualBarcode] = useState("");
  const [showManualInput, setShowManualInput] = useState(Platform.OS === "web");

  const isScanningRef = useRef(false);
  const lastDirectionsKeyRef = useRef(serializeDirectionsParam(metricDirections));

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
    const getCameraPermissions = async () => {
      const { status } = await Camera.requestCameraPermissionsAsync();
      setHasPermission(status === "granted");
    };
    getCameraPermissions();
  }, []);

  useEffect(() => {
    const currentKey = serializeDirectionsParam(metricDirections);
    if (!scannedProduct?.barcode || currentKey === lastDirectionsKeyRef.current) {
      return;
    }
    lastDirectionsKeyRef.current = currentKey;
    let cancelled = false;
    fetch(
      `${API_URL}/products/${encodeURIComponent(
        scannedProduct.barcode
      )}?directions=${encodeURIComponent(currentKey)}`
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((updated) => {
        if (!cancelled && updated) {
          setScannedProduct(updated);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [metricDirections, scannedProduct?.barcode]);

  const processBarcode = async (barcodeToFetch) => {
    const cleanBarcode = barcodeToFetch.trim();
    if (!cleanBarcode) return;

    isScanningRef.current = true;
    setScanned(true);
    setScannedBarcode(cleanBarcode);
    setLoading(true);
    setErrorMsg(null);
    setScannedProduct(null);

    console.log(`[ScanScreen] Contacting backend at ${API_URL}/products for barcode: ${cleanBarcode}`);

    try {
      lastDirectionsKeyRef.current = serializeDirectionsParam(metricDirections);
      const response = await fetch(`${API_URL}/products`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          barcode: cleanBarcode,
          category: category,
          directions: metricDirections,
        }),
      });

      if (!response.ok) {
        throw new Error(`Server returned HTTP ${response.status}`);
      }

      const product = await response.json();
      console.log("[ScanScreen] Successfully saved and received product:", product);
      setScannedProduct(product);
    } catch (error) {
      console.error("[ScanScreen] Error saving product:", error);
      setErrorMsg(
        `Failed to reach backend at ${API_URL}. Check if your backend container is running and on the same network.`
      );
    } finally {
      setLoading(false);
    }
  };

  const handleBarCodeScanned = ({ data, type }) => {
    if (isScanningRef.current || scanned || !data) return;
    isScanningRef.current = true;
    console.log(`[ScanScreen] Barcode detected by camera: ${data} (format: ${type})`);
    processBarcode(data);
  };

  const handleRescan = () => {
    isScanningRef.current = false;
    setScanned(false);
    setScannedBarcode(null);
    setScannedProduct(null);
    setErrorMsg(null);
  };

  const handleManualSubmit = () => {
    if (manualBarcode.trim()) {
      processBarcode(manualBarcode);
      setManualBarcode("");
    }
  };

  if (hasPermission === null) {
    return (
      <View style={[styles.centerContainer, { backgroundColor: theme.background }]}>
        <ActivityIndicator size="large" color={theme.primary} />
        <Text style={[styles.loadingText, { color: theme.textSecondary }]}>
          Requesting camera permission...
        </Text>
      </View>
    );
  }

  if (hasPermission === false) {
    return (
      <View style={[styles.centerContainer, { backgroundColor: theme.background }]}>
        <Text style={[styles.errorText, { color: theme.dangerText }]}>
          Camera permission was denied.
        </Text>
        <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
          You can still enter barcodes manually below:
        </Text>
        <TextInput
          style={[
            styles.manualInput,
            {
              borderColor: theme.borderStrong,
              backgroundColor: theme.surfaceElevated,
              color: theme.text,
            },
          ]}
          placeholder="e.g. 7340191149779"
          placeholderTextColor={theme.textMuted}
          value={manualBarcode}
          onChangeText={setManualBarcode}
          keyboardType="numeric"
        />
        <TouchableOpacity
          style={[styles.manualSubmitBtn, { backgroundColor: theme.success }]}
          onPress={handleManualSubmit}
        >
          <Text style={styles.buttonText}>Submit Barcode</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Camera Viewport with sibling overlay */}
      <View style={styles.cameraWrapper}>
        <CameraView
          style={styles.camera}
          facing="back"
          barcodeScannerSettings={{
            barcodeTypes: ["ean13", "ean8", "upc_a", "upc_e", "code128", "code39"],
          }}
          onBarcodeScanned={scanned ? undefined : handleBarCodeScanned}
        />

        {!scanned && (
          <View style={styles.overlay} pointerEvents="none">
            <View style={styles.scanTarget} />
            <Text style={styles.hintText}>
              {Platform.OS === "web"
                ? "Desktop webcam active • Enter barcode below"
                : "Center barcode inside frame"}
            </Text>
          </View>
        )}
      </View>

      {/* Control Panel below the camera */}
      <ScrollView
        style={[styles.controls, { backgroundColor: theme.surface }]}
        contentContainerStyle={styles.controlsContent}
        keyboardShouldPersistTaps="handled"
      >
        {loading && (
          <View style={[styles.statusBox, { backgroundColor: theme.surfaceAccent }]}>
            <ActivityIndicator size="small" color={theme.primary} />
            <Text style={[styles.statusText, { color: theme.primary }]}>
              Scanned: {scannedBarcode} — Looking up on Open Food Facts...
            </Text>
          </View>
        )}

        {errorMsg && (
          <View style={[styles.errorBox, { backgroundColor: theme.dangerBg }]}>
            <Text style={[styles.errorBoxText, { color: theme.dangerText }]}>{errorMsg}</Text>
          </View>
        )}

        {scannedProduct && (
          <View
            style={[
              styles.productCard,
              { backgroundColor: theme.surfaceAccent, borderLeftColor: theme.primary },
            ]}
          >
            <View style={styles.productHeaderRow}>
              <ProductThumbnail uri={scannedProduct.image_url} theme={theme} size={56} />
              <View style={styles.productHeaderText}>
                <Text style={[styles.productTitle, { color: theme.text }]}>
                  {scannedProduct.name || `Barcode ${scannedProduct.barcode}`}
                </Text>
                {scannedProduct.brand && (
                  <Text style={[styles.productBrand, { color: theme.textSecondary }]}>
                    Brand: {scannedProduct.brand}
                  </Text>
                )}
                <Text style={[styles.productCategory, { color: theme.textMuted }]}>
                  Category: {scannedProduct.category.toUpperCase()} {category === "auto" ? "✨ (auto-detected)" : ""}
                  {scannedProduct.category_product_count > 0
                    ? ` • Ranked among ${scannedProduct.category_product_count} item${scannedProduct.category_product_count === 1 ? "" : "s"}`
                    : ""}
                </Text>
              </View>
            </View>

            {scannedProduct.metrics && Object.keys(scannedProduct.metrics).length > 0 ? (
              <View style={styles.nutrientRow}>
                {METRIC_ORDER.map((mKey) => {
                  const mData = scannedProduct.metrics[mKey];
                  if (!mData) return null;
                  const rankText = mData.rank != null ? `#${mData.rank}` : "N/R";
                  const isDefaultMetric = mKey === defaultMetricKey;
                  return (
                    <View
                      key={mKey}
                      style={[
                        styles.nutrientPill,
                        { backgroundColor: theme.surface, borderColor: theme.borderAccent },
                        isDefaultMetric && {
                          borderColor: theme.primary,
                          borderWidth: 1.5,
                        },
                      ]}
                    >
                      <View style={styles.pillTopRow}>
                        <Text style={[styles.pillLabel, { color: theme.textSecondary }]}>
                          {METRIC_SHORT_LABELS[mKey] || mKey}
                        </Text>
                        <Text
                          style={[
                            styles.pillRank,
                            { color: theme.primary, backgroundColor: theme.primarySoft },
                            mData.rank == null && {
                              color: theme.textMuted,
                              backgroundColor: theme.surfaceMuted,
                            },
                          ]}
                        >
                          {rankText}
                        </Text>
                      </View>
                      <Text style={[styles.pillValue, { color: theme.text }]}>
                        {mData.value !== null && mData.value !== undefined
                          ? `${mData.value} ${mData.unit}`
                          : "-"}
                      </Text>
                    </View>
                  );
                })}
              </View>
            ) : scannedProduct.nutrition_facts && scannedProduct.nutrition_facts.length > 0 ? (
              <View style={styles.nutrientRow}>
                {scannedProduct.nutrition_facts.map((f) => (
                  <View
                    key={f.metric}
                    style={[
                      styles.nutrientPill,
                      { backgroundColor: theme.surface, borderColor: theme.borderAccent },
                    ]}
                  >
                    <Text style={[styles.pillLabel, { color: theme.textSecondary }]}>
                      {METRIC_SHORT_LABELS[f.metric] || f.metric}
                    </Text>
                    <Text style={[styles.pillValue, { color: theme.text }]}>
                      {f.value !== null ? `${f.value} ${f.unit}` : "-"}
                    </Text>
                  </View>
                ))}
              </View>
            ) : (
              <Text style={[styles.noFactsText, { color: theme.textMuted }]}>
                No nutrition facts recorded yet
              </Text>
            )}
          </View>
        )}

        {!scanned && (
          <>
            <Text style={[styles.label, { color: theme.textSecondary }]}>
              Category to assign:
            </Text>
            <TouchableOpacity
              style={[
                styles.pickerTrigger,
                { borderColor: theme.border, backgroundColor: theme.surfaceElevated },
              ]}
              onPress={() => setCategoryModalVisible(true)}
            >
              <Text style={[styles.pickerTriggerText, { color: theme.text }]}>
                {SCAN_CATEGORY_OPTIONS.find((c) => c.value === category)?.label || category}
              </Text>
              <Text style={[styles.pickerChevron, { color: theme.textSecondary }]}>▾</Text>
            </TouchableOpacity>
          </>
        )}

        {scanned ? (
          <TouchableOpacity
            style={[styles.rescanButton, { backgroundColor: theme.warning }]}
            onPress={handleRescan}
          >
            <Text style={styles.buttonText}>Scan Another Barcode</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            style={styles.toggleManualBtn}
            onPress={() => setShowManualInput(!showManualInput)}
          >
            <Text style={[styles.toggleManualText, { color: theme.primary }]}>
              {showManualInput ? "Hide Manual Input" : "Or Enter Barcode Manually"}
            </Text>
          </TouchableOpacity>
        )}

        {showManualInput && !scanned && (
          <View style={styles.manualBox}>
            <TextInput
              style={[
                styles.manualInput,
                {
                  borderColor: theme.borderStrong,
                  backgroundColor: theme.surfaceElevated,
                  color: theme.text,
                },
              ]}
              placeholder="e.g. 6414891801020"
              placeholderTextColor={theme.textMuted}
              value={manualBarcode}
              onChangeText={setManualBarcode}
              onSubmitEditing={handleManualSubmit}
              returnKeyType="search"
              keyboardType="numeric"
            />
            <TouchableOpacity
              style={[styles.manualSubmitBtn, { backgroundColor: theme.success }]}
              onPress={handleManualSubmit}
            >
              <Text style={styles.buttonText}>Look Up</Text>
            </TouchableOpacity>
          </View>
        )}

        <TouchableOpacity
          style={[styles.rankingButton, { backgroundColor: theme.primary }]}
          onPress={() => navigation.navigate("Ranking")}
        >
          <Text style={styles.buttonText}>View Category Rankings</Text>
        </TouchableOpacity>
      </ScrollView>

      <Modal
        visible={categoryModalVisible}
        transparent
        statusBarTranslucent
        navigationBarTranslucent
        animationType="fade"
        onRequestClose={() => setCategoryModalVisible(false)}
      >
        <Pressable
          style={[styles.modalBackdrop, { backgroundColor: theme.modalBackdrop }]}
          onPress={() => setCategoryModalVisible(false)}
        >
          <Pressable
            style={[styles.modalCard, { backgroundColor: theme.surface }]}
            onPress={() => {}}
          >
            <Text style={[styles.modalTitle, { color: theme.text }]}>
              Select Category
            </Text>
            <ScrollView style={styles.modalList}>
              {SCAN_CATEGORY_OPTIONS.map((c) => {
                const isSelected = c.value === category;
                return (
                  <TouchableOpacity
                    key={c.value}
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
                    onPress={() => {
                      setCategory(c.value);
                      setCategoryModalVisible(false);
                    }}
                  >
                    <Text
                      style={[
                        styles.modalOptionText,
                        { color: theme.text },
                        isSelected && { color: theme.primary, fontWeight: "700" },
                      ]}
                    >
                      {c.label}
                    </Text>
                    <Text style={[styles.modalRadio, { color: theme.primary }]}>
                      {isSelected ? "●" : "○"}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            <TouchableOpacity
              style={[styles.modalCloseBtn, { backgroundColor: theme.surfaceMuted }]}
              onPress={() => setCategoryModalVisible(false)}
            >
              <Text style={[styles.modalCloseText, { color: theme.textSecondary }]}>
                Close
              </Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>
      <DefaultMetricModal
        visible={settingsVisible}
        onClose={() => setSettingsVisible(false)}
        theme={theme}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#000" },
  centerContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
    backgroundColor: "#f5f5f5",
  },
  cameraWrapper: {
    flex: 1,
    position: "relative",
    backgroundColor: "#000",
  },
  camera: {
    flex: 1,
    width: "100%",
  },
  overlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: "center",
    alignItems: "center",
  },
  scanTarget: {
    width: 260,
    height: 140,
    borderWidth: 2,
    borderColor: "#4A90E2",
    borderRadius: 12,
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  hintText: {
    color: "#fff",
    marginTop: 12,
    fontSize: 14,
    backgroundColor: "rgba(0,0,0,0.6)",
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 8,
  },
  controls: {
    maxHeight: 330,
    backgroundColor: "#ffffff",
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
  },
  controlsContent: {
    padding: 16,
  },
  label: { fontSize: 13, fontWeight: "600", color: "#444", marginBottom: 4 },
  pickerTrigger: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 11,
    marginBottom: 10,
  },
  pickerTriggerText: { fontSize: 14, fontWeight: "500" },
  pickerChevron: { fontSize: 14, marginLeft: 8 },
  statusBox: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    padding: 10,
    backgroundColor: "#eef6ff",
    borderRadius: 8,
    marginBottom: 10,
  },
  statusText: { marginLeft: 8, color: "#4A90E2", fontWeight: "600", fontSize: 13 },
  errorBox: {
    padding: 10,
    backgroundColor: "#ffebee",
    borderRadius: 8,
    marginBottom: 10,
  },
  errorBoxText: { color: "#d32f2f", fontSize: 13, textAlign: "center" },
  productCard: {
    padding: 12,
    backgroundColor: "#f0f7ff",
    borderRadius: 8,
    borderLeftWidth: 4,
    borderLeftColor: "#4A90E2",
    marginBottom: 12,
  },
  productHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  productHeaderText: {
    flex: 1,
  },
  productTitle: { fontSize: 16, fontWeight: "bold", color: "#1a1a1a" },
  productBrand: { fontSize: 13, color: "#555", marginTop: 2 },
  productCategory: { fontSize: 12, color: "#888", marginTop: 2, fontWeight: "500" },
  nutrientRow: { flexDirection: "row", flexWrap: "wrap", marginTop: 8, gap: 6 },
  nutrientPill: {
    backgroundColor: "#fff",
    paddingVertical: 5,
    paddingHorizontal: 8,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "#d0e3ff",
    minWidth: 76,
  },
  pillTopRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 6,
    marginBottom: 2,
  },
  pillLabel: { fontSize: 10, color: "#666", textTransform: "uppercase", fontWeight: "600" },
  pillRank: {
    fontSize: 10,
    fontWeight: "bold",
    color: "#4A90E2",
    backgroundColor: "#e8f2ff",
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 4,
  },
  pillRankMuted: {
    color: "#888",
    backgroundColor: "#f0f0f0",
  },
  pillValue: { fontSize: 12, fontWeight: "bold", color: "#1a1a1a" },
  noFactsText: { fontSize: 12, color: "#999", marginTop: 6, fontStyle: "italic" },
  rescanButton: {
    backgroundColor: "#FF9500",
    padding: 14,
    borderRadius: 8,
    alignItems: "center",
    marginBottom: 8,
  },
  toggleManualBtn: {
    alignItems: "center",
    paddingVertical: 6,
    marginBottom: 8,
  },
  toggleManualText: {
    color: "#4A90E2",
    fontSize: 14,
    fontWeight: "600",
  },
  manualBox: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 10,
  },
  manualInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: "#ccc",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 14,
    backgroundColor: "#fafafa",
  },
  manualSubmitBtn: {
    backgroundColor: "#34A853",
    paddingHorizontal: 16,
    justifyContent: "center",
    borderRadius: 8,
  },
  rankingButton: {
    backgroundColor: "#4A90E2",
    padding: 14,
    borderRadius: 8,
    alignItems: "center",
  },
  buttonText: { color: "#fff", fontSize: 15, fontWeight: "bold" },
  loadingText: { marginTop: 10, color: "#666" },
  errorText: { fontSize: 18, fontWeight: "bold", color: "#d32f2f" },
  subtitle: { fontSize: 14, color: "#666", marginTop: 6, textAlign: "center", marginBottom: 12 },
  modalBackdrop: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  modalCard: {
    width: "100%",
    maxWidth: 360,
    maxHeight: "80%",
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
    marginBottom: 12,
  },
  modalList: {
    marginBottom: 8,
  },
  modalOption: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    marginBottom: 8,
  },
  modalOptionText: {
    fontSize: 15,
    fontWeight: "500",
  },
  modalRadio: {
    fontSize: 16,
  },
  modalCloseBtn: {
    paddingVertical: 10,
    alignItems: "center",
    borderRadius: 8,
  },
  modalCloseText: {
    fontSize: 14,
    fontWeight: "600",
  },
});
