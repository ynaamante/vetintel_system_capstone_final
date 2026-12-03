import AppHeader from '../components/AppHeader';
import { roundedScreenPanel } from '../components/HeaderSurface';
import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../context/ThemeContext';
import { colors } from '../theme/colors';

type Detail = { label: string; value?: string | null };

export default function PersonalContactInformationScreen({ route }: any) {
  const { colors: tc, isDark } = useTheme();
  const profile = route.params?.profile || {};
  const personal: Detail[] = [
    { label: 'Full Name', value: profile.name },
    { label: 'Address', value: profile.address || [profile.houseUnit, profile.street, profile.barangay].filter(Boolean).join(', ') },
    { label: 'City / Municipality', value: profile.city },
    { label: 'Province', value: profile.province },
    { label: 'Postal Code', value: profile.postalCode },
  ];
  const contact: Detail[] = [
    { label: 'Mobile Number', value: profile.phone },
    { label: 'Email Address', value: profile.email },
    { label: 'Preferred Contact Method', value: profile.preferredContactMethod || (profile.email ? 'Email' : '') },
  ];
  const s = styles(tc, isDark);
  const renderCard = (title: string, rows: Detail[]) => (
    <View style={s.card}>
      <View style={s.cardHeader}><Text style={s.cardTitle}>{title}</Text></View>
      {rows.map((row, index) => (
        <View key={row.label} style={[s.row, index === rows.length - 1 && s.lastRow]}>
          <Text style={s.label}>{row.label}</Text>
          <Text style={s.value}>{row.value?.trim() || 'Not provided'}</Text>
        </View>
      ))}
    </View>
  );

  return (
    <SafeAreaView style={s.safe} edges={['top', 'left', 'right']}>
      <AppHeader title="Personal & Contact Information" subtitle="Owner details and contact information." />
      <View style={s.panel}>
        <ScrollView contentContainerStyle={s.container}>
          {renderCard('Personal Information', personal)}
          {renderCard('Contact Information', contact)}
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = (tc: any, isDark: boolean) => StyleSheet.create({
  safe: { flex: 1, backgroundColor: tc.background },
  panel: { ...roundedScreenPanel, backgroundColor: isDark ? tc.background : colors.white },
  container: { paddingHorizontal: 14, paddingTop: 18, paddingBottom: 28, gap: 18 },
  card: { backgroundColor: tc.surface, borderWidth: 1, borderColor: isDark ? tc.border : '#D5E8E5', borderRadius: 18, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 4 },
  cardHeader: { backgroundColor: isDark ? colors.primarySoftDark : '#DDF7F2', borderRadius: 13, paddingHorizontal: 14, paddingVertical: 10, marginBottom: 8 },
  cardTitle: { color: isDark ? tc.text : colors.deepForest, fontSize: 20, lineHeight: 26, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: isDark ? tc.border : '#D8E7E5', gap: 10 },
  lastRow: { borderBottomWidth: 0 },
  label: { width: '38%', color: tc.textSecondary, fontSize: 14, lineHeight: 19, fontWeight: '700' },
  value: { flex: 1, color: tc.text, fontSize: 15, lineHeight: 21 },
});
