import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { colors } from '../theme/colors';

type Props = { label: string; loading: boolean; disabled: boolean; onPress: () => void; compact?: boolean };

export default function PetLayaAuthButton({ label, loading, disabled, onPress, compact = false }: Props) {
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, busy: loading }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, compact && styles.compactButton]}
    >
      <LinearGradient
        colors={[colors.primary, colors.primaryHover, colors.deepForest]}
        locations={[0, 0.62, 1]}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={[styles.fill, compact && styles.compactFill]}
      >
        {loading ? <ActivityIndicator color={colors.white} /> : <Text style={styles.label}>{label}</Text>}
      </LinearGradient>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: { alignSelf: 'stretch', borderRadius: 12, overflow: 'hidden', marginBottom: 21 },
  fill: { minHeight: 54, paddingVertical: 12, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  compactButton: { marginBottom: 9 },
  compactFill: { minHeight: 46, paddingVertical: 8 },
  label: { color: colors.white, fontSize: 18, fontWeight: '700', textAlign: 'center' },
});
