import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../context/ThemeContext';
import { colors } from '../theme/colors';

type Props = {
  selected: number;
  total: number;
  actionLabel: string;
  onSelectAll: () => void;
  onCancel: () => void;
  onAction: () => void;
};

export default function BulkSelectionBar({ selected, total, actionLabel, onSelectAll, onCancel, onAction }: Props) {
  const { isDark, colors: theme } = useTheme();
  const accent = isDark ? colors.eucalyptus : colors.primaryHover;
  return (
    <View style={[styles.bar, { borderColor: theme.border, backgroundColor: isDark ? theme.surface : colors.hoverMenu }]}>
      <View style={styles.row}>
        <TouchableOpacity accessibilityRole="button" disabled={!total} onPress={onSelectAll} style={styles.control}>
          <Text style={[styles.label, { color: accent }]}>{total > 0 && selected === total ? 'Clear selection' : 'Select All'}</Text>
        </TouchableOpacity>
        <Text accessibilityLiveRegion="polite" style={{ color: theme.textMuted }}>{selected} selected</Text>
        <TouchableOpacity accessibilityRole="button" onPress={onCancel} style={styles.control}>
          <Text style={[styles.label, { color: theme.text }]}>Cancel</Text>
        </TouchableOpacity>
      </View>
      <TouchableOpacity accessibilityRole="button" disabled={!selected} onPress={onAction} style={[styles.primary, !selected && styles.disabled]}>
        <Text style={[styles.label, { color: colors.white }]}>{actionLabel}</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { borderRadius: 11, borderWidth: 1, paddingHorizontal: 9, marginVertical: 6 },
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 4 },
  control: { minHeight: 42, paddingHorizontal: 3, justifyContent: 'center' },
  primary: { minHeight: 42, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 8, marginBottom: 6, borderRadius: 8, backgroundColor: colors.primary },
  label: { fontSize: 14, fontWeight: '700', textAlign: 'center' },
  disabled: { opacity: 0.45 },
});
