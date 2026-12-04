import ArchiveDialog from '../components/ArchiveDialog';
import BulkSelectionBar from '../components/BulkSelectionBar';
import OwnerTabHeader from '../components/OwnerTabHeader';
import { roundedScreenPanel } from '../components/HeaderSurface';
import React, { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, ActivityIndicator, RefreshControl, Image } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import Toast from 'react-native-toast-message';
import { useTheme } from '../context/ThemeContext';
import { colors } from '../theme/colors';
import { useAuth } from '../context/AuthContext';
import { isDiseaseAlert } from './AlertsScreen';
import { useOwnerNotifications } from '../context/OwnerNotificationsContext';
import { petsApi, ownerCareApi, ownerSharedRecordsApi } from '../services/api';
import { upcomingAppointments, dateLabel, statusLabel } from '../utils/ownerCare';
const GREEN = colors.primary;
const HOME_BOLD = { fontWeight: '700' as const };
const panelOverlap = roundedScreenPanel.borderTopLeftRadius;
type PetArchiveItem = { id: string | number; source: 'account' | 'clinic'; name: string };
const petKey = (pet: PetArchiveItem) => `${pet.source}-${pet.id}`;
export default function HomeScreen({ navigation }: any) {
  const { colors: tc, isDark } = useTheme();
  const { token } = useAuth();
  const { notifications, refresh: refreshNotifications, error: notificationError } = useOwnerNotifications();
  const [pets, setPets] = useState<any[]>([]);
  const [care, setCare] = useState<any>({ clinicPets: [], appointments: [] });
  const [shares, setShares] = useState<any[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selection, setSelection] = useState<string[] | null>(null);
  const [archiveTargets, setArchiveTargets] = useState<PetArchiveItem[]>([]);
  const [archiveError, setArchiveError] = useState('');
  const [archiving, setArchiving] = useState(false);
  const archiveBusy = useRef(false);
  const dataRevision = useRef(0);

  const s = styles(tc, isDark);
  const load = useCallback(async (active: () => boolean = () => true) => {
    if (!token) return;
    const revision = ++dataRevision.current;
    const results = await Promise.allSettled([petsApi.list(token), ownerCareApi.overview(token), ownerSharedRecordsApi.list(token)]);
    if (!active() || dataRevision.current !== revision) return;
    const failures: string[] = [];
    results.forEach((result, index) => {
      if (result.status === 'rejected') failures.push(['Pets', 'Clinic appointments', 'Shared records'][index] + ': ' + (result.reason?.message || 'Unable to load.'));
      else if (index === 0) setPets(result.value);
      else if (index === 1) setCare(result.value);
      else setShares(result.value);
    });
    setErrors(failures); setLoading(false);
  }, [token]);
  useFocusEffect(useCallback(() => {
    let active = true; void load(() => active);
    const timer = setInterval(() => { void load(() => active); }, 30000);
    return () => { active = false; clearInterval(timer); };
  }, [load]));
  const refresh = async () => { setRefreshing(true); try { await Promise.all([load(), refreshNotifications()]); } finally { setRefreshing(false); } };
  const upcoming = upcomingAppointments(care.appointments);
  const next = upcoming.find(a => !['pending', 'pending_confirmation'].includes(a.status));
  const pending = upcoming.filter(a => ['pending', 'pending_confirmation'].includes(a.status));
  const reminders = notifications.filter(n => !n.read).slice(0, 2);
  const allPets = [...pets.map(p => ({ ...p, source: 'account' })), ...care.clinicPets.map((p: any) => ({ ...p, source: 'clinic' }))];
  const selectedPets = allPets.filter(pet => selection?.includes(petKey(pet)));
  const togglePet = (key: string) => setSelection(current => current?.includes(key) ? current.filter(value => value !== key) : [...(current || []), key]);
  const confirmArchive = async () => {
    if (!token || !archiveTargets.length || archiveBusy.current) return;
    const keys = new Set(archiveTargets.map(petKey));
    archiveBusy.current = true;
    setArchiving(true); setArchiveError(''); dataRevision.current++;
    try {
      await ownerCareApi.archivePets(archiveTargets.map(pet => ({ pet_id: String(pet.id), source: pet.source })), true, token);
      dataRevision.current++;
      setCare((current: any) => ({ ...current, clinicPets: current.clinicPets.filter((pet: any) => !keys.has(petKey({ ...pet, source: 'clinic' }))) }));
      setPets(current => current.filter(pet => !keys.has(petKey({ ...pet, source: 'account' }))));
      setArchiveTargets([]);
      setSelection(null);
      Toast.show({ type: 'conversationSuccess', text1: `${keys.size} pet${keys.size === 1 ? '' : 's'} archived`, text2: 'Moved to Archived pets.' });
      await load();
    } catch (failure: any) { setArchiveError(failure.message || 'Unable to archive the selected pets.'); }
    finally { archiveBusy.current = false; setArchiving(false); }
  };
  const openPet = (pet: any) => navigation.navigate('PetProfile', { petId: pet.id, pet });
  const icon = (name: any, size = 26, color = GREEN) => <Ionicons name={name} size={size} color={color} />;
  const section = (title: string, trailing?: React.ReactNode) => <View style={s.section}><Text accessibilityRole="header" style={s.sectionTitle}>{title}</Text>{trailing}</View>;
  const records = (bundles: any[]) => bundles.map(bundle => <View key={bundle.id} style={s.record}>
    <Text style={s.name}>{bundle.petName} · {bundle.clinicName}</Text><Text style={s.small}>{dateLabel(bundle.createdAt)}</Text>
    {!!bundle.message && <Text style={s.body}>{bundle.message}</Text>}
    {bundle.records.map((r: any) => <View key={r.id} style={s.recordLine}><Text style={s.kicker}>{r.category}</Text><Text style={s.name}>{r.title}</Text><Text style={s.body}>{r.detail}</Text>{!!r.date && <Text style={s.small}>{dateLabel(r.date)}</Text>}</View>)}
  </View>);
  const actionColor = isDark ? colors.eucalyptus : GREEN;
  return (
    <SafeAreaView style={s.safe} edges={['left', 'right']}>
      <OwnerTabHeader title="Home" panelOverlap={panelOverlap} />
      <View style={s.contentPanel}>
        {loading ? <ActivityIndicator style={s.scroll} color={actionColor} /> : (
          <ScrollView style={s.scroll} contentContainerStyle={s.container} contentInsetAdjustmentBehavior="never"
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={actionColor} />}>
            <Text style={s.intro}>Manage your pet’s health, appointments, and care.</Text>
            {[...errors, ...(notificationError ? [notificationError] : [])].map(error => (
              <TouchableOpacity key={error} onPress={refresh} style={s.error}><Text style={s.body}>{error} Tap to retry.</Text></TouchableOpacity>
            ))}
            {section('Care overview')}
            <View style={s.overview}>
              <TouchableOpacity accessibilityRole="button" onPress={() => navigation.navigate('Appointments')}>
                <Text style={s.kicker}>Next appointment</Text>
                <View style={s.appointment}>
                  <View style={s.calendar}>
                    <Text style={s.month}>{next ? new Date(next.start_time).toLocaleDateString(undefined, { month: 'short' }).toUpperCase() : 'NEXT'}</Text>
                    <Text style={s.day}>{next ? new Date(next.start_time).getDate() : '—'}</Text>
                  </View>
                  <View style={s.appointmentDetail}>
                    <Text style={s.name}>{next ? `${next.pet} · ${next.reason}` : 'No confirmed visits yet'}</Text>
                    <Text style={s.small}>{next ? `${new Date(next.start_time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} · ${next.clinic_name || next.practitioner}` : 'Book a visit or view your requests'}</Text>
                  </View>
                  {icon('chevron-forward', 17, tc.text)}
                </View>
              </TouchableOpacity>
              {pending.length > 0 && (
                <TouchableOpacity style={s.careRow} onPress={() => navigation.navigate('Appointments')}>
                  {icon('time-outline', 18, colors.warningText)}
                  <Text style={[s.small, s.flex]}>{pending.length} request{pending.length === 1 ? '' : 's'} · Awaiting clinic confirmation</Text>
                  {icon('chevron-forward', 16, tc.text)}
                </TouchableOpacity>
              )}
              {reminders.map(reminder => (
                <TouchableOpacity key={reminder.id} style={s.careRow} onPress={() => navigation.navigate(isDiseaseAlert(reminder) ? 'Alerts' : 'Notifications')}>
                  <View style={[s.dot, { backgroundColor: reminder.severity === 'high' ? colors.warning : actionColor }]} />
                  <Text numberOfLines={2} style={[s.small, s.flex]}>{reminder.title} · {reminder.message}</Text>
                  {icon('chevron-forward', 16, tc.text)}
                </TouchableOpacity>
              ))}
              {!reminders.length && <View style={s.careRow}>{icon('checkmark-circle-outline', 20, actionColor)}<Text style={s.small}>No unread clinic reminders.</Text></View>}
            </View>
            <TouchableOpacity accessibilityRole="button" style={s.book} onPress={() => navigation.navigate('BookAppointment')}>
              {icon('calendar-outline', 22, colors.white)}<Text style={s.bookText}>Book appointment</Text>
            </TouchableOpacity>
            {section('My pets', (
              selection === null && <TouchableOpacity accessibilityRole="button" style={s.add} onPress={() => navigation.navigate('AddPet')}>
                {icon('add', 20, actionColor)}<Text style={s.link}>Add pet</Text>
              </TouchableOpacity>
            ))}
            {selection !== null && <BulkSelectionBar selected={selectedPets.length} total={allPets.length}
              actionLabel="Archive selected"
              onSelectAll={() => setSelection(selectedPets.length === allPets.length ? [] : allPets.map(petKey))}
              onCancel={() => setSelection(null)}
              onAction={() => { setArchiveError(''); setArchiveTargets(selectedPets); }} />}
            {!allPets.length && (
              <TouchableOpacity style={s.record} onPress={() => navigation.navigate('AddPet')}>
                <Text style={s.name}>Welcome! Add your first pet</Text>
                <Text style={s.body}>Clinic records appear when your clinic registers your account email.</Text>
              </TouchableOpacity>
            )}
            {allPets.map(pet => {
              const key = petKey(pet);
              const checked = selection?.includes(key) ?? false;
              const visit = pet.source === 'clinic' ? upcoming.find(a => String(a.pet_id) === String(pet.id) && String(a.clinic_id) === String(pet.clinic_id)) : null;
              return (
                <TouchableOpacity key={key} accessibilityRole={selection === null ? 'button' : 'checkbox'}
                  accessibilityState={selection === null ? undefined : { checked }} accessibilityLabel={pet.name}
                  style={[s.petCard, checked && s.selectedPet]} onPress={() => selection === null ? openPet(pet) : togglePet(key)}
                  onLongPress={selection === null ? () => setSelection([key]) : undefined} delayLongPress={250}
                  accessibilityHint={selection === null ? 'Long press to archive pets.' : undefined}>
                  {pet.photo_url ? <Image source={{ uri: pet.photo_url }} style={s.avatar} /> : <View style={s.avatar}>{icon('paw-outline', 29, actionColor)}</View>}
                  <View style={s.flex}>
                    <View style={s.petInfo}>
                      <View style={s.flex}>
                        <Text style={s.name}>{pet.name}</Text>
                        <Text style={s.small}>{pet.species} · {pet.breed || 'Breed not recorded'}</Text>
                        <Text style={s.small}>{pet.source === 'clinic' ? pet.clinic_name : pet.age ? `${pet.age} years old · My pet` : 'My pet'}</Text>
                      </View>
                      {selection === null ? icon('chevron-forward', 17, tc.text) : icon(checked ? 'checkbox' : 'square-outline', 21, actionColor)}
                    </View>
                    {visit && (
                      <View style={s.petMeta}>
                        <View style={s.pill}><View style={[s.dot, { backgroundColor: actionColor }]} /><Text style={s.pillText}>{statusLabel(visit.status)}</Text></View>
                        <Text style={s.visitDate}>{dateLabel(visit.start_time)}</Text>
                      </View>
                    )}
                  </View>
                </TouchableOpacity>
              );
            })}
            <TouchableOpacity accessibilityRole="button" style={s.archived} onPress={() => { setSelection(null); navigation.navigate('ArchivedPets'); }}>
              <Text style={s.archiveLink}>View archived pets</Text>
            </TouchableOpacity>
            {section('Explore care')}
            <View style={s.explore}>
              {([{ name: 'Nearby clinics', sub: 'Find the right care', icon: 'location-outline', route: 'NearbyClinics' },
                { name: 'Health tips', sub: 'Everyday pet care', icon: 'book-outline', route: 'HealthTips' }] as const).map(item => (
                <TouchableOpacity key={item.route} accessibilityRole="button" style={s.exploreCard} onPress={() => navigation.navigate(item.route)}>
                  {icon(item.icon, 24, actionColor)}
                  <View style={s.flex}><Text style={s.cardLabel}>{item.name}</Text><Text style={s.small}>{item.sub}</Text></View>
                  {icon('chevron-forward', 14, tc.text)}
                </TouchableOpacity>
              ))}
            </View>
            <TouchableOpacity accessibilityRole="button" style={s.advisory} onPress={() => navigation.navigate('Notifications')}>
              {icon('shield-checkmark-outline', 23, actionColor)}<Text style={[s.cardLabel, s.flex]}>Clinic alerts & reminders</Text>{icon('chevron-forward', 17, tc.text)}
            </TouchableOpacity>
            {shares.length > 0 && <View style={s.sharedRecords}>{section('Shared by your clinic')}{records(shares)}</View>}
          </ScrollView>
        )}
      </View>
      <ArchiveDialog visible={archiveTargets.length > 0} title="Archive selected pets?"
        subject={archiveTargets.length === 1 ? archiveTargets[0].name : `${archiveTargets.length} pets`}
        description="The selected pets will move to Archived pets. You can restore them anytime. Their clinic records are kept."
        confirmLabel="Archive" busy={archiving} error={archiveError} onConfirm={() => void confirmArchive()} onCancel={() => setArchiveTargets([])} />
    </SafeAreaView>
  );
}

const styles = (tc: typeof colors.light, dark: boolean) => {
  const ink = dark ? tc.text : colors.ink;
  const accent = dark ? colors.eucalyptus : GREEN;
  const shadow = { shadowColor: colors.ink, shadowOpacity: 0.08, shadowRadius: 5, shadowOffset: { width: 0, height: 2 }, elevation: 2 };
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: tc.background },
    flex: { flex: 1 },
    scroll: { flex: 1 },
    contentPanel: { ...roundedScreenPanel, backgroundColor: tc.background, marginTop: -panelOverlap },
    container: { paddingHorizontal: 16, paddingTop: 15, paddingBottom: 14 },
    intro: { color: tc.textMuted, fontSize: 13, lineHeight: 18, marginHorizontal: 4, marginBottom: 17 },
    section: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 11, gap: 8 },
    sectionTitle: { ...HOME_BOLD, fontSize: 19, lineHeight: 24, letterSpacing: -0.3, color: ink },
    small: { fontSize: 12, lineHeight: 16, color: tc.textMuted },
    body: { fontSize: 13, lineHeight: 19, color: tc.textSecondary },
    name: { ...HOME_BOLD, fontSize: 15, lineHeight: 19, color: ink },
    overview: { borderRadius: 14, backgroundColor: dark ? tc.surface : colors.headerStart, paddingHorizontal: 15, paddingTop: 13 },
    kicker: { ...HOME_BOLD, fontSize: 11, color: accent, marginBottom: 5, textTransform: 'uppercase' },
    appointment: { flexDirection: 'row', gap: 10, alignItems: 'center', paddingBottom: 7 },
    appointmentDetail: { flex: 1, borderLeftWidth: 1, borderColor: dark ? tc.border : colors.headerBorder, paddingLeft: 10 },
    calendar: { width: 49, minHeight: 46, justifyContent: 'center', borderRadius: 8, padding: 3, backgroundColor: dark ? tc.background : colors.white, alignItems: 'center' },
    month: { ...HOME_BOLD, color: accent, fontSize: 11, lineHeight: 14 },
    day: { ...HOME_BOLD, color: ink, fontSize: 24, lineHeight: 26 },
    careRow: { flexDirection: 'row', alignItems: 'center', gap: 7, borderTopWidth: 1, borderColor: dark ? tc.border : colors.headerBorder, paddingVertical: 8 },
    dot: { width: 7, height: 7, borderRadius: 4 },
    book: { backgroundColor: GREEN, borderRadius: 10, minHeight: 44, padding: 8, flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center', marginTop: 13, marginBottom: 20 },
    bookText: { ...HOME_BOLD, color: colors.white, fontSize: 16, lineHeight: 21 },
    add: { flexDirection: 'row', alignItems: 'center', gap: 3, minHeight: 28 },
    link: { ...HOME_BOLD, fontSize: 14, color: accent },
    petCard: { flexDirection: 'row', alignItems: 'stretch', gap: 10, borderWidth: 1, borderColor: tc.border, borderRadius: 13, padding: 10, marginBottom: 7, backgroundColor: tc.surface, ...shadow },
    selectedPet: { borderColor: accent },
    avatar: { width: 69, minHeight: 69, borderRadius: 10, backgroundColor: dark ? tc.background : colors.paleSage, alignItems: 'center', justifyContent: 'center' },
    petInfo: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    petMeta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 5, borderTopWidth: 1, borderColor: tc.border, paddingTop: 4, marginTop: 4 },
    pill: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: dark ? tc.background : colors.paleSage, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 10 },
    pillText: { fontSize: 11, color: accent },
    visitDate: { fontSize: 11, color: tc.textMuted },
    archived: { alignSelf: 'flex-end', paddingVertical: 7, marginBottom: 6 },
    archiveLink: { fontSize: 12, color: accent },
    explore: { flexDirection: 'row', gap: 10 },
    exploreCard: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 66, paddingHorizontal: 10, paddingVertical: 10, borderWidth: 1, borderColor: tc.border, borderRadius: 12, backgroundColor: dark ? tc.surface : colors.hoverMenu },
    cardLabel: { ...HOME_BOLD, fontSize: 13, lineHeight: 17, color: ink },
    advisory: { flexDirection: 'row', alignItems: 'center', gap: 9, borderWidth: 1, borderColor: tc.border, borderRadius: 12, minHeight: 50, paddingHorizontal: 12, paddingVertical: 9, marginTop: 12, backgroundColor: dark ? tc.surface : colors.statStart, ...shadow },
    sharedRecords: { marginTop: 16 },
    record: { padding: 14, borderRadius: 14, borderWidth: 1, borderColor: tc.border, backgroundColor: tc.surface, marginBottom: 10 },
    recordLine: { paddingTop: 8, borderTopWidth: 1, borderColor: tc.border, marginTop: 8 },
    error: { padding: 12, borderRadius: 10, backgroundColor: dark ? tc.surface : colors.warningBg, marginBottom: 8 },
  });
};
