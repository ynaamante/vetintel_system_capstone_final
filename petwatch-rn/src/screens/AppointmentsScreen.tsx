import OwnerTabHeader from '../components/OwnerTabHeader';
import { roundedScreenPanel } from '../components/HeaderSurface';
import React, { useCallback, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, FlatList, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../context/ThemeContext';
import { colors } from '../theme/colors';
import { useAuth } from '../context/AuthContext';
import { ownerCareApi } from '../services/api';
import { dateLabel, statusLabel, upcomingAppointments } from '../utils/ownerCare';
export default function AppointmentsScreen({ navigation }: any) {
  const { colors: tc, isDark } = useTheme();
  const { token } = useAuth();
  const [rows, setRows] = useState<any[]>([]);
  const [pets, setPets] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('upcoming');
  const [search, setSearch] = useState('');
  const load = useCallback(async (active: () => boolean = () => true) => {
    if (!token) return;
    try { const data = await ownerCareApi.overview(token); if (active()) { setRows(data.appointments); setPets(data.clinicPets || []); setError(''); } }
    catch (failure: any) { if (active()) setError(failure.message || 'Unable to load appointments.'); }
    finally { if (active()) setLoading(false); }
  }, [token]);
  useFocusEffect(useCallback(() => { let active = true; void load(() => active); const timer = setInterval(() => { void load(() => active); }, 30000); return () => { active = false; clearInterval(timer); }; }, [load]));
  const upcoming = upcomingAppointments(rows);
  const past = rows.filter(a => !upcoming.some(u => String(u.id) === String(a.id))).sort((a,b) => new Date(b.start_time).getTime() - new Date(a.start_time).getTime());
  const query = search.trim().toLowerCase();
  const visible = (tab === 'upcoming' ? upcoming : past).filter(item => !query || [item.pet, item.reason, item.clinic_name, item.practitioner, statusLabel(item.status), dateLabel(item.start_time)].some(value => String(value || '').toLowerCase().includes(query)));
  const s = styles(tc, isDark);
  const accent = isDark ? colors.eucalyptus : colors.primary;
  const pending = (item: any) => ['pending', 'pending_confirmation'].includes(item.status);
  const badge = (item: any) => pending(item) ? 'Pending' : statusLabel(item.status);
  const statusPalette = (item: any) => {
    if (pending(item)) return { background: colors.warningBg, text: colors.warningText };
    if (['cancelled', 'canceled', 'no_show'].includes(item.status)) return { background: colors.dangerBg, text: colors.dangerText };
    return { background: colors.successBg, text: colors.successText };
  };
  return (
    <SafeAreaView style={s.safe} edges={['left', 'right']}>
      <OwnerTabHeader title="Appointments" subtitle="Manage your pet’s clinic visits." panelOverlap={roundedScreenPanel.borderTopLeftRadius} />
      <View style={s.panel}>
        <View style={s.controls}>
          <TouchableOpacity accessibilityRole="button" style={s.book} onPress={() => navigation.navigate('BookAppointment')}>
            <LinearGradient colors={[colors.primary, colors.primaryHover]} style={s.bookFill}>
              <Ionicons name="calendar-outline" size={23} color={colors.white} />
              <Text style={s.bookText}>Book Appointment</Text>
            </LinearGradient>
          </TouchableOpacity>
          <View style={s.tabs}>
            {['upcoming', 'past'].map(value => (
              <TouchableOpacity key={value} accessibilityRole="tab" accessibilityState={{ selected: tab === value }}
                style={[s.tab, tab === value && s.activeTab]} onPress={() => setTab(value)}>
                <Text style={[s.tabText, tab === value && s.activeTabText]}>{value === 'upcoming' ? `Upcoming (${upcoming.length})` : 'Past'}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <View style={s.search}>
            <Ionicons name="search-outline" size={21} color={tc.textMuted} />
            <TextInput accessibilityLabel="Search appointments" placeholder="Search appointments" placeholderTextColor={tc.textMuted}
              value={search} onChangeText={setSearch} style={s.searchInput} />
            {!!search && <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => setSearch('')}>
              <Ionicons name="close-circle-outline" size={21} color={tc.textMuted} />
            </TouchableOpacity>}
          </View>
        </View>
        {!!error && <TouchableOpacity onPress={() => load()}><Text style={s.error}>{error} Tap to retry.</Text></TouchableOpacity>}
        <FlatList
          data={visible}
          keyExtractor={item => String(item.id)}
          contentContainerStyle={s.list}
          refreshing={loading}
          onRefresh={() => { setLoading(true); void load(); }}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => {
            const palette = statusPalette(item);
            const pet = pets.find(p => String(p.id) === String(item.pet_id));
            const date = new Date(item.start_time);
            const hasDate = Number.isFinite(date.getTime());
            const time = hasDate ? date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : 'Time unavailable';
            const reason = item.reason || 'Clinic appointment';
            const petSummary = [item.pet, pet?.species].filter(Boolean).join(' · ');
            const clinic = item.clinic_name || 'Clinic not recorded';

            return (
              <TouchableOpacity accessibilityRole="button"
                accessibilityLabel={`View ${reason} for ${item.pet || 'your pet'}, ${dateLabel(item.start_time)}, ${time}, ${badge(item)}, ${clinic}`}
                style={s.card} onPress={() => navigation.navigate('AppointmentDetails', { appointment: item, pet })}>
                <View style={s.cardTop}>
                  <View style={s.dateTile}>
                    {hasDate && <Text style={s.month}>{date.toLocaleDateString(undefined, { month: 'short' }).toUpperCase()}</Text>}
                    <Text style={s.day}>{hasDate ? date.getDate() : '—'}</Text>
                    {hasDate && <Text style={s.year}>{date.getFullYear()}</Text>}
                  </View>
                  <View style={s.appointmentCopy}>
                    <View style={s.summaryRow}>
                      <Text style={s.time}>{time}</Text>
                      <View style={[s.badge, { backgroundColor: palette.background }]}>
                        <View style={[s.dot, { backgroundColor: palette.text }]} />
                        <Text style={[s.badgeText, { color: palette.text }]}>{badge(item)}</Text>
                      </View>
                    </View>
                    <Text style={s.name}>{reason}</Text>
                    {!!petSummary && <Text style={s.text}>{petSummary}</Text>}
                  </View>
                </View>
                <View style={s.clinicRow}>
                  <Ionicons name="location-outline" size={20} color={accent} />
                  <Text style={s.clinicName}>{clinic}</Text>
                  <Ionicons name="chevron-forward" size={17} color={tc.text} />
                </View>
              </TouchableOpacity>
            );
          }}
          ListEmptyComponent={
            <View style={s.empty}>
              <Ionicons name="calendar-outline" size={36} color={tc.textMuted} />
              <Text style={s.text}>{loading ? 'Loading appointments…' : error ? 'Appointments could not be loaded.' : query ? 'No matching appointments.' : tab === 'upcoming' ? 'No upcoming appointments.' : 'No past appointments.'}</Text>
            </View>
          }
        />
      </View>
    </SafeAreaView>
  );
}

const styles = (tc: typeof colors.light, dark: boolean) => {
  const accent = dark ? colors.eucalyptus : colors.primary;
  const ink = dark ? tc.text : colors.ink;
  const shadow = { shadowColor: colors.ink, shadowOpacity: 0.11, shadowOffset: { width: 0, height: 2 }, shadowRadius: 4, elevation: 2 };
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: tc.background },
    panel: { ...roundedScreenPanel, marginTop: -roundedScreenPanel.borderTopLeftRadius, backgroundColor: tc.background },
    controls: { paddingHorizontal: 16, paddingTop: 15, gap: 15 },
    book: { borderRadius: 11, overflow: 'hidden' },
    bookFill: { minHeight: 45, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 11, padding: 8 },
    bookText: { color: colors.white, fontSize: 16, fontWeight: '700' },
    tabs: { flexDirection: 'row', gap: 4, backgroundColor: dark ? tc.surface : colors.headerEnd, borderRadius: 13, padding: 6 },
    tab: { flex: 1, minHeight: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center', padding: 5 },
    activeTab: { backgroundColor: tc.background, ...shadow },
    tabText: { color: tc.text, textAlign: 'center', fontWeight: '700', fontSize: 14 },
    activeTabText: { color: accent },
    search: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: tc.border, borderRadius: 11, paddingHorizontal: 11, backgroundColor: tc.surface },
    searchInput: { flex: 1, minWidth: 0, color: tc.text, fontSize: 14, paddingVertical: 8 },
    list: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 24 },
    card: { padding: 11, backgroundColor: tc.surface, borderWidth: 1, borderColor: tc.border, borderRadius: 13, marginBottom: 12, ...shadow },
    cardTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    dateTile: { width: 58, minHeight: 68, backgroundColor: dark ? tc.background : colors.headerStart, borderRadius: 9, alignItems: 'center', justifyContent: 'center', paddingVertical: 4 },
    month: { color: accent, fontSize: 12, lineHeight: 15, fontWeight: '700' },
    day: { color: accent, fontSize: 27, lineHeight: 30, fontWeight: '800' },
    year: { color: tc.textMuted, fontSize: 11, lineHeight: 14 },
    appointmentCopy: { flex: 1, borderLeftWidth: 1, borderColor: tc.border, paddingLeft: 11 },
    summaryRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between', gap: 4 },
    time: { color: tc.textMuted, fontSize: 13, lineHeight: 17 },
    name: { color: ink, fontSize: 17, lineHeight: 22, fontWeight: '800' },
    text: { color: tc.textMuted, fontSize: 13, lineHeight: 18 },
    badge: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 14, paddingHorizontal: 7, paddingVertical: 3 },
    dot: { width: 7, height: 7, borderRadius: 4 },
    badgeText: { fontSize: 11, lineHeight: 15, fontWeight: '600' },
    clinicRow: { flexDirection: 'row', alignItems: 'center', gap: 7, borderTopWidth: 1, borderColor: tc.border, paddingTop: 8, marginTop: 9 },
    clinicName: { flex: 1, color: tc.text, fontSize: 14, fontWeight: '600' },
    empty: { padding: 26, alignItems: 'center', gap: 10 },
    error: { color: dark ? colors.dangerTextDark : colors.dangerText, paddingHorizontal: 16, paddingTop: 10 },
  });
};
