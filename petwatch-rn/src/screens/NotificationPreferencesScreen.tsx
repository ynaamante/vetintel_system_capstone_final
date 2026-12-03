import AppHeader from '../components/AppHeader';
import { roundedScreenPanel } from '../components/HeaderSurface';
import React, { useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import Toast from 'react-native-toast-message';
import { useTheme } from '../context/ThemeContext';
import { colors, spacing } from '../theme/colors';

type Preferences = { vaccination: boolean; appointments: boolean; deworming: boolean; outbreaks: boolean; tips: boolean };
const defaults: Preferences = { vaccination: true, appointments: true, deworming: true, outbreaks: true, tips: false };
const options: { key: keyof Preferences; title: string; description: string; icon: string }[] = [
  { key: 'appointments', title: 'Appointment Updates', description: 'Confirmations, reminders, cancellations, and rescheduling.', icon: 'calendar-outline' },
  { key: 'vaccination', title: 'Vaccination Reminders', description: 'Upcoming vaccines and important pet health reminders.', icon: 'paw-outline' },
  { key: 'deworming', title: 'Deworming Reminders', description: 'Treatment schedules and follow-up reminders.', icon: 'medical-outline' },
  { key: 'outbreaks', title: 'Disease Outbreak Alerts', description: 'Health alerts from participating veterinary clinics.', icon: 'megaphone-outline' },
  { key: 'tips', title: 'Health Tips', description: 'Everyday guidance for your pet’s care.', icon: 'book-outline' },
];

export default function NotificationPreferencesScreen({ navigation, route }: any) {
  const { colors: tc, isDark } = useTheme();
  const [preferences, setPreferences] = useState<Preferences>({ ...defaults, ...route.params?.preferences });
  const s = styles(tc, isDark);
  const save = () => {
    Toast.show({ type: 'success', text1: 'Preferences saved!' });
    navigation.navigate('Main', { screen: 'Profile', params: { updatedNotificationPreferences: preferences } });
  };

  return (
    <SafeAreaView style={s.safe} edges={['top', 'left', 'right']}>
      <AppHeader title="Notification Preferences" subtitle="Choose the alerts and how you want to receive them." />
      <View style={s.panel}>
        <ScrollView contentContainerStyle={s.content}>
          <View style={s.card}>
            <View style={s.sectionHeader}>
              <View style={s.headerIcon}><Ionicons name="options-outline" size={28} color={colors.primary} /></View>
              <View style={s.headerCopy}><Text style={s.sectionTitle}>Notification Types</Text><Text style={s.sectionDescription}>Choose which updates you want to receive.</Text></View>
            </View>
            {options.map((option, index) => (
              <View key={option.key} style={[s.optionRow, index === options.length - 1 && s.lastOptionRow]}>
                <View style={s.optionIcon}><Ionicons name={option.icon as any} size={25} color={colors.primary} /></View>
                <View style={s.optionCopy}><Text style={s.optionTitle}>{option.title}</Text><Text style={s.optionDescription}>{option.description}</Text></View>
                <Switch
                  accessibilityLabel={option.title}
                  value={preferences[option.key]}
                  onValueChange={value => setPreferences(current => ({ ...current, [option.key]: value }))}
                  trackColor={{ false: isDark ? '#526A67' : '#CBD3D5', true: colors.primary }}
                  thumbColor={colors.white}
                />
              </View>
            ))}
          </View>
        </ScrollView>
        <View style={s.footer}>
          <TouchableOpacity style={s.saveButton} onPress={save}><Text style={s.saveText}>Save Preferences</Text></TouchableOpacity>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = (tc: any, isDark: boolean) => StyleSheet.create({
  safe: { flex: 1, backgroundColor: tc.background },
  panel: { ...roundedScreenPanel, backgroundColor: isDark ? tc.background : colors.white },
  content: { padding: spacing.md, paddingBottom: 22 },
  card: { backgroundColor: tc.surface, borderRadius: 20, borderWidth: 1, borderColor: isDark ? tc.border : '#D7ECE8', paddingHorizontal: 14, paddingTop: 14, paddingBottom: 4 },
  sectionHeader: { minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: isDark ? colors.primarySoftDark : '#DDF7F2', borderRadius: 15, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 8 },
  headerIcon: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 15, backgroundColor: isDark ? tc.surface : '#CFF2EB' },
  headerCopy: { flex: 1 },
  sectionTitle: { color: isDark ? tc.text : colors.deepForest, fontSize: 18, fontWeight: '700' },
  sectionDescription: { color: tc.textSecondary, fontSize: 13, lineHeight: 18, marginTop: 2 },
  optionRow: { minHeight: 82, flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: isDark ? tc.border : '#E2ECEA' },
  lastOptionRow: { borderBottomWidth: 0 },
  optionIcon: { width: 46, height: 46, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: isDark ? tc.background : '#DDF7F2' },
  optionCopy: { flex: 1 },
  optionTitle: { color: tc.text, fontSize: 15, lineHeight: 20, fontWeight: '700' },
  optionDescription: { color: tc.textSecondary, fontSize: 12, lineHeight: 16, marginTop: 2 },
  footer: { paddingHorizontal: spacing.md, paddingTop: 8, paddingBottom: 12, backgroundColor: tc.surface },
  saveButton: { minHeight: 54, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary, borderRadius: 16 },
  saveText: { color: colors.white, fontSize: 17, fontWeight: '700' },
});
