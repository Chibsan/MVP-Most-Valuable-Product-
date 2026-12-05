import React from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import { useAppTheme } from "../constants/theme";

export default function HomeScreen({ navigation }) {
  const theme = useAppTheme();

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <Text style={[styles.logo, { color: theme.primary }]}>MVP4U</Text>
      <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
        Your Ultimate Product Scanner
      </Text>

      <TouchableOpacity
        style={[styles.button, { backgroundColor: theme.primary }]}
        onPress={() => navigation.navigate("Scan")}
      >
        <Text style={styles.buttonText}>Scan Products</Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={[
          styles.shopListButton,
          { borderColor: theme.primary, backgroundColor: theme.surface },
        ]}
        onPress={() => navigation.navigate("ShopList")}
      >
        <Text style={[styles.shopListButtonText, { color: theme.primary }]}>
          In Home Shop List
        </Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: "center", alignItems: "center" },
  logo: { fontSize: 48, fontWeight: "bold", marginBottom: 10 },
  subtitle: { fontSize: 16, marginBottom: 40 },
  button: { padding: 15, borderRadius: 8, width: "80%", alignItems: "center" },
  buttonText: { color: "white", fontSize: 18, fontWeight: "600" },

  shopListButton: {
    marginTop: 14,
    width: "80%",
    paddingVertical: 15,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: "#1E88E5",
    backgroundColor: "#FFFFFF",
    alignItems: "center",
  },
  shopListButtonText: {
    color: "#1E88E5",
    fontSize: 16,
    fontWeight: "600",
  },
});
