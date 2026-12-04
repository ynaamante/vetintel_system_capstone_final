import React, { useState } from 'react';
import { Modal, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';
import { colors } from '../theme/colors';

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const dateKey = (year: number, month: number, day: number) =>
  `${String(year).padStart(4, '0')}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

type Props = { selected: string; initialDate: Date | null; onSelect: (value: string) => void; onClose: () => void };

export default function PetBirthDatePicker({ selected, initialDate, onSelect, onClose }: Props) {
  const { colors: theme, isDark } = useTheme();
  const today = new Date();
  const todayKey = dateKey(today.getFullYear(), today.getMonth(), today.getDate());
  const [month, setMonth] = useState(initialDate?.getUTCMonth() ?? today.getMonth());
  const [year, setYear] = useState(initialDate?.getUTCFullYear() ?? today.getFullYear());
  const [yearInput, setYearInput] = useState(String(year));
  const accent = isDark ? colors.eucalyptus : colors.primary;
  const first = new Date(0);
  first.setUTCFullYear(year, month, 1);
  const last = new Date(first);
  last.setUTCMonth(month + 1, 0);
  const offset = first.getUTCDay();
  const cellCount = Math.ceil((offset + last.getUTCDate()) / 7) * 7;
  const canGoBack = year > 1000 || month > 0;
  const canGoForward = year < today.getFullYear() || month < today.getMonth();

  const moveMonth = (step: number) => {
    const next = new Date(first);
    next.setUTCMonth(month + step);
    setYear(next.getUTCFullYear());
    setYearInput(String(next.getUTCFullYear()));
    setMonth(next.getUTCMonth());
  };

  const changeYear = (value: string) => {
    const digits = value.replace(/\D/g, '').slice(0, 4);
    setYearInput(digits);
    const next = Number(digits);
    if (next < 1000 || next > today.getFullYear()) return;
    setYear(next);
    if (next === today.getFullYear() && month > today.getMonth()) setMonth(today.getMonth());
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.card, { backgroundColor: theme.surface }]} accessibilityViewIsModal>
          <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>Date of birth</Text>
          <View style={styles.navigation}>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Previous month" disabled={!canGoBack} onPress={() => moveMonth(-1)} style={styles.arrow}>
              <Ionicons name="chevron-back" size={22} color={canGoBack ? accent : theme.border} />
            </TouchableOpacity>
            <Text style={[styles.month, { color: theme.text }]}>{first.toLocaleDateString(undefined, { month: 'long', timeZone: 'UTC' })}</Text>
            <TextInput accessibilityLabel="Change birth year" keyboardType="number-pad" maxLength={4} value={yearInput}
              onChangeText={changeYear} onBlur={() => setYearInput(String(year))} selectTextOnFocus
              style={[styles.year, { color: theme.text, borderColor: theme.border }]} />
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Next month" disabled={!canGoForward} onPress={() => moveMonth(1)} style={styles.arrow}>
              <Ionicons name="chevron-forward" size={22} color={canGoForward ? accent : theme.border} />
            </TouchableOpacity>
          </View>
          <View style={styles.grid}>
            {weekdays.map(day => <View key={day} style={styles.cell}><Text style={{ color: theme.textMuted, fontSize: 11 }}>{day}</Text></View>)}
            {Array.from({ length: cellCount }, (_, index) => {
              const day = index - offset + 1;
              if (day < 1 || day > last.getUTCDate()) return <View key={index} style={styles.cell} />;
              const key = dateKey(year, month, day);
              const active = selected === key;
              const disabled = key > todayKey;
              return (
                <TouchableOpacity key={index} accessibilityRole="button" accessibilityLabel={key} accessibilityState={{ selected: active, disabled }}
                  disabled={disabled} onPress={() => onSelect(key)} style={styles.cell}>
                  <View style={[styles.day, active && styles.selectedDay]}>
                    <Text style={{ color: active ? colors.white : disabled ? theme.textMuted : theme.text, opacity: disabled ? 0.45 : 1 }}>{day}</Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
          <TouchableOpacity accessibilityRole="button" onPress={onClose} style={styles.cancel}>
            <Text style={{ color: accent, fontWeight: '700' }}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.overlay, padding: 14 },
  card: { width: '100%', maxWidth: 370, borderRadius: 16, padding: 12 },
  title: { fontSize: 19, fontWeight: '700', marginHorizontal: 5, marginBottom: 6 },
  navigation: { flexDirection: 'row', alignItems: 'center', gap: 5, justifyContent: 'space-between' },
  arrow: { width: 40, minHeight: 42, alignItems: 'center', justifyContent: 'center' },
  month: { flex: 1, fontWeight: '700', textAlign: 'center' },
  year: { width: 58, minHeight: 37, textAlign: 'center', borderWidth: 1, borderRadius: 7, paddingVertical: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 5 },
  cell: { width: '14.285%', minHeight: 38, alignItems: 'center', justifyContent: 'center' },
  day: { minWidth: 30, minHeight: 30, alignItems: 'center', justifyContent: 'center', borderRadius: 15 },
  selectedDay: { backgroundColor: colors.primary },
  cancel: { alignSelf: 'flex-end', minHeight: 42, paddingHorizontal: 12, justifyContent: 'center' },
});
