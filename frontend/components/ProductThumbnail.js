import React, { useEffect, useState } from "react";
import { Image, StyleSheet, Text, View } from "react-native";

export default function ProductThumbnail({ uri, theme, size = 52 }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [uri]);

  if (!uri || failed) {
    return (
      <View
        style={[
          styles.placeholder,
          {
            width: size,
            height: size,
            backgroundColor: theme.surfaceMuted,
            borderColor: theme.border,
          },
        ]}
      >
        <Text style={[styles.placeholderText, { color: theme.textMuted }]}>—</Text>
      </View>
    );
  }

  return (
    <View
      style={[
        styles.imageBox,
        {
          width: size,
          height: size,
          borderColor: theme.border,
        },
      ]}
    >
      <Image
        source={{ uri }}
        style={{ width: size - 6, height: size - 6 }}
        resizeMode="contain"
        onError={() => setFailed(true)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  imageBox: {
    backgroundColor: "#ffffff",
    borderRadius: 8,
    borderWidth: 1,
    justifyContent: "center",
    alignItems: "center",
    overflow: "hidden",
  },
  placeholder: {
    borderRadius: 8,
    borderWidth: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  placeholderText: {
    fontSize: 16,
    fontWeight: "600",
  },
});
