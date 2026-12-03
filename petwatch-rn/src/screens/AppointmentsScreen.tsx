import AppHeader from '../components/AppHeader';
import { roundedScreenPanel } from '../components/HeaderSurface';
import React, { useCallback, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, FlatList, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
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
  const pending = (item: any) => ['pending', 'pending_confirmation'].includes(item.status);
  const badge = (item: any) => pending(item) ? 'Pending' : statusLabel(item.status);
  const statusPalette = (item: any) => {
    if (pending(item)) return { background: colors.warningBg, text: colors.warningText };
    if (['cancelled', 'canceled', 'no_show'].includes(item.status)) return { background: colors.dangerBg, text: colors.dangerText };
    return { background: colors.successBg, text: colors.successText };
  };
  return <SafeAreaView style={s.safe} edges={['top','left','right']}>
    <AppHeader title="Appointments" subtitle="Manage your pet’s clinic visits." onBack={() => navigation.navigate('Home')} />
    <View style={s.panel}>
      <View style={s.controls}>
        <TouchableOpacity style={s.book} onPress={() => navigation.navigate('BookAppointment')}><Text style={s.bookText}>Book Appointment</Text></TouchableOpacity>
        <View style={s.tabs}>{['upcoming','past'].map(value => <TouchableOpacity key={value} accessibilityRole="tab" accessibilityState={{ selected: tab === value }} style={[s.tab, tab === value && s.activeTab]} onPress={() => setTab(value)}><Text style={[s.tabText, tab === value && s.activeTabText]}>{value === 'upcoming' ? `Upcoming (${upcoming.length})` : 'Past'}</Text></TouchableOpacity>)}</View>
        <View style={s.search}><Ionicons name="search-outline" size={23} color={tc.textMuted} /><TextInput accessibilityLabel="Search appointments" placeholder="Search appointments" placeholderTextColor={tc.textMuted} value={search} onChangeText={setSearch} style={s.searchInput} />{!!search && <TouchableOpacity accessibilityLabel="Clear search" onPress={() => setSearch('')}><Ionicons name="close-circle-outline" size={21} color={tc.textMuted} /></TouchableOpacity>}</View>
      </View>
      {!!error && <TouchableOpacity onPress={() => load()}><Text style={s.error}>{error} Tap to retry.</Text></TouchableOpacity>}
      <FlatList data={visible} keyExtractor={item => String(item.id)} contentContainerStyle={s.list} refreshing={loading} onRefresh={() => { setLoading(true); void load(); }} keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => {
          const palette = statusPalette(item);
          const pet = pets.find(p => String(p.id) === String(item.pet_id));
          return <TouchableOpacity accessibilityLabel={`View ${item.reason} appointment for ${item.pet}`} style={s.card} onPress={() => navigation.navigate('AppointmentDetails', { appointment: item, pet })}>
          <View style={s.cardTop}><Text style={s.date}>{dateLabel(item.start_time)} · {new Date(item.start_time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</Text><View style={[s.badge, { backgroundColor: palette.background }]}><View style={[s.dot, { backgroundColor: palette.text }]} /><Text style={[s.badgeText, { color: palette.text }]}>{badge(item)}</Text></View></View>
          <Text style={s.name}>{item.reason || 'Clinic appointment'}</Text>
          <Text style={s.text}>{item.pet} · {item.practitioner || 'Veterinarian to be assigned'}</Text>
          <View style={s.clinicRow}><Text style={[s.text, { flex: 1, color: tc.text }]}>{item.clinic_name}</Text><Ionicons name="chevron-forward" size={22} color={tc.text} /></View>
          </TouchableOpacity>;
        }}
        ListEmptyComponent={<View style={s.empty}><Ionicons name="calendar-outline" size={40} color={tc.textMuted} /><Text style={s.text}>{loading ? 'Loading appointments...' : error ? 'Appointments could not be loaded.' : query ? 'No matching appointments.' : tab === 'upcoming' ? 'No upcoming appointments.' : 'No past appointments.'}</Text></View>} />
    </View>
  </SafeAreaView>;
}
const styles = (tc: any, dark: boolean) => StyleSheet.create({
  safe: { flex: 1, backgroundColor: tc.background }, panel: { ...roundedScreenPanel, backgroundColor: dark ? tc.background : colors.light.background }, controls: { paddingHorizontal: 16, paddingTop: 22 },
  book: { minHeight: 46, backgroundColor: colors.primary, borderRadius: 12, alignItems: 'center', justifyContent: 'center', padding: 10 }, bookText: { color: colors.white, fontSize: 17, fontWeight: '700' }, tabs: { flexDirection: 'row', backgroundColor: dark ? tc.surface : colors.light.surface, borderWidth: 1, borderColor: tc.border, borderRadius: 13, padding: 2, marginTop: 16 }, tab: { flex: 1, minHeight: 42, borderRadius: 11, alignItems: 'center', justifyContent: 'center' }, activeTab: { backgroundColor: colors.primary }, tabText: { color: tc.text, fontWeight: '700', fontSize: 15 }, activeTabText: { color: colors.white },
  search: { minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: tc.border, borderRadius: 13, paddingHorizontal: 12, marginTop: 15, marginBottom: 16 }, searchInput: { flex: 1, color: tc.text, fontSize: 15, paddingVertical: 9 }, list: { paddingHorizontal: 16, paddingBottom: 24 },
  card: { padding: 14, backgroundColor: tc.surface, borderWidth: 1, borderColor: tc.border, borderRadius: 13, marginBottom: 16, shadowColor: '#000', shadowOpacity: 0.09, shadowOffset: { width: 0, height: 2 }, shadowRadius: 2, elevation: 2 }, cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 5 }, date: { flexShrink: 1, color: dark ? tc.text : colors.ink, fontSize: 13, lineHeight: 19, fontWeight: '700' }, name: { color: tc.text, fontSize: 18, lineHeight: 24, fontWeight: '700' }, text: { color: tc.textSecondary, fontSize: 14, lineHeight: 21 }, badge: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 6 }, dot: { width: 8, height: 8, borderRadius: 4 }, badgeText: { fontSize: 12, fontWeight: '700' }, clinicRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: 1, borderColor: tc.border, paddingTop: 10, marginTop: 9 }, empty: { padding: 30, alignItems: 'center', gap: 12 }, error: { color: colors.danger, paddingHorizontal: 16, paddingBottom: 12 }, backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' }, sheet: { minHeight: '80%', maxHeight: '92%', backgroundColor: tc.surface, borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 22 }, sheetHeader: { height: 29, alignItems: 'flex-end', justifyContent: 'center' }, sheetGrip: { position: 'absolute', top: 6, alignSelf: 'center', width: 54, height: 6, borderRadius: 5, backgroundColor: dark ? tc.border : '#9DBBB8' }, closeButton: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }, sheetTitle: { fontSize: 24, lineHeight: 30, fontWeight: '800', color: tc.text, marginBottom: 14 }, detailsScroll: { flex: 1 }, detailsContent: { paddingBottom: 8 }, summaryCard: { backgroundColor: dark ? tc.background : '#DDF4F1', borderRadius: 16, padding: 14, marginBottom: 12 }, summaryTop: { flexDirection: 'row', alignItems: 'center', gap: 10 }, summaryLabel: { color: colors.deepForest, fontSize: 14, lineHeight: 20 }, summaryService: { color: tc.text, fontSize: 22, lineHeight: 28, fontWeight: '800' }, summaryDivider: { height: 1, backgroundColor: dark ? tc.border : '#B5DCD7', marginVertical: 12 }, dateTimeRow: { flexDirection: 'row', gap: 10 }, dateTimeCard: { flex: 1, minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: 11, backgroundColor: dark ? tc.surface : '#CBEAE6', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 9 }, detailLabel: { color: colors.deepForest, fontSize: 13, lineHeight: 18 }, detailValue: { color: tc.text, fontSize: 15, lineHeight: 21, fontWeight: '700' }, sectionTitle: { color: tc.text, fontSize: 17, lineHeight: 23, fontWeight: '800', marginTop: 5, marginBottom: 7 }, petInfoCard: { minHeight: 88, flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 15, borderWidth: 1, borderColor: dark ? tc.border : '#B9DFDB', backgroundColor: dark ? tc.background : '#DDF4F1', padding: 10, marginBottom: 11 }, petPhoto: { width: 72, height: 72, borderRadius: 13, overflow: 'hidden', backgroundColor: dark ? tc.surface : colors.white, alignItems: 'center', justifyContent: 'center' }, petInfoName: { color: tc.text, fontSize: 18, lineHeight: 24, fontWeight: '800' }, petInfoText: { color: tc.textSecondary, fontSize: 13, lineHeight: 19 }, clinicInfoCard: { minHeight: 58, justifyContent: 'center', borderRadius: 15, backgroundColor: dark ? tc.background : '#DDF4F1', paddingHorizontal: 15, paddingVertical: 11, marginBottom: 10 }, clinicInfoName: { color: tc.text, fontSize: 17, fontWeight: '700' }, clinicInfoSub: { color: tc.textSecondary, fontSize: 13, marginTop: 3 }, instructionsCard: { minHeight: 66, flexDirection: 'row', alignItems: 'center', gap: 11, borderRadius: 15, backgroundColor: dark ? tc.background : '#DDF4F1', paddingHorizontal: 13, paddingVertical: 11 }, instructionsText: { flex: 1, color: tc.text, fontSize: 14, lineHeight: 20 }, pendingHint: { color: tc.textSecondary, fontSize: 13, marginTop: 9 }, doneButton: { minHeight: 52, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: colors.primary, marginTop: 10 }, doneText: { color: colors.white, fontSize: 17, fontWeight: '700' },
});
