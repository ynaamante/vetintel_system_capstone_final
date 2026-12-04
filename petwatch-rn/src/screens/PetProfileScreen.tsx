import OwnerTabHeader from '../components/OwnerTabHeader';
import { roundedScreenPanel } from '../components/HeaderSurface';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, StyleSheet, Image, Modal, ActivityIndicator, Platform, Alert, Linking } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useFonts } from 'expo-font';
import { isDiseaseAlert } from './AlertsScreen';
import NavigationIcon from '../components/NavigationIcon';
import QRCode from 'react-native-qrcode-svg';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import Toast from 'react-native-toast-message';
import { savePetPhoto } from '../services/petPhoto';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { useOwnerNotifications } from '../context/OwnerNotificationsContext';
import { ownerSharedRecordsApi, petsApi, ownerCareApi, petSharingApi } from '../services/api';
import { colors } from '../theme/colors';
import { dateLabel } from '../utils/ownerCare';

const GREEN = colors.primary;
const profileFonts = { PetLayaProfileBold: require('../assets/fonts/Lato-Bold.ttf') };
const panelOverlap = roundedScreenPanel.borderTopLeftRadius;
export default function PetProfileScreen({ navigation, route }: any) {
  const insets = useSafeAreaInsets();
  const [fontLoaded] = useFonts(profileFonts);
  const [pet, setPet] = useState<any>(route.params?.pet);
  const clinicPet = pet?.source === 'clinic';
  const { token } = useAuth();
  const { colors: tc, isDark } = useTheme();
  const { notifications } = useOwnerNotifications();
  const [tab, setTab] = useState('overview');
  const [qr, setQr] = useState<{ value: string; expiresAt: string } | null>(null);
  const [qrLoading, setQrLoading] = useState(false);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (!qr) return; const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, [qr]);
  const showQR = async () => {
    if (!token || qrLoading) return;
    if (!clinicPet) { setSheet({ title: 'Pet medical-history QR', body: 'Register this pet at your clinic using your account email to link its medical history. Open the clinic-linked pet profile to show its QR.' }); return; }
    setQrLoading(true);
    try { const result = await petSharingApi.issue(String(pet.id), token); setNow(Date.now()); setQr(result); }
    catch (failure: any) { setSheet({ title: 'Pet QR', body: failure.message || 'Unable to create your QR. Please try again.' }); }
    finally { setQrLoading(false); }
  };
  const [uploading, setUploading] = useState(false);
  const uploadInProgress = useRef(false);
  const profileRevision = useRef(0);
  const uploadPhoto = async () => {
    if (!token || uploadInProgress.current) return;
    uploadInProgress.current = true;
    profileRevision.current++;
    setUploading(true);
    try {
      if (Platform.OS !== 'web') {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          Alert.alert('Photo access needed', 'Allow photo access to choose a pet picture. You can enable it in your phone settings.',
            [{ text: 'Cancel', style: 'cancel' }, { text: 'Open settings', onPress: () => { void Linking.openSettings(); } }]);
          return;
        }
      }
      const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1,1], quality: 1 });
      if (picked.canceled || !picked.assets?.[0]) return;
      const asset = picked.assets[0];
      const resize = Math.max(asset.width,asset.height) > 800 ? [{ resize: asset.width >= asset.height ? { width: 800 } : { height: 800 } }] : [];
      const image = await ImageManipulator.manipulateAsync(asset.uri, resize, { compress: 0.75, format: ImageManipulator.SaveFormat.JPEG, base64: true });
      if (!image.base64) throw new Error('Unable to read this photo. Please choose another image.');
      const saved = await savePetPhoto(String(pet.id), clinicPet, `data:image/jpeg;base64,${image.base64}`, token);
      profileRevision.current++;
      setPet((current: any) => ({ ...current, ...saved }));
      navigation.setParams({ pet: { ...pet, ...saved } });
      Toast.show({ type: 'success', text1: 'Photo uploaded', text2: 'Your pet picture has been saved.', visibilityTime: 5000 });
    } catch (failure: any) { setSheet({ title: 'Photo upload', body: failure.message || 'Unable to upload your pet photo. Please try again.' }); }
    finally { uploadInProgress.current = false; setUploading(false); }
  };
  const openEdit = () => navigation.navigate('EditPetProfile', { petId: pet.id, pet, source: clinicPet ? 'clinic' : 'account', returnTo: 'PetProfile' });
  const [shares, setShares] = useState<any[]>([]);
  const [clinicActivity, setClinicActivity] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [sheet, setSheet] = useState<{ title: string; body: string } | null>(null);
  const load = useCallback(async (active: () => boolean = () => true) => {
    if (!token || !pet || uploadInProgress.current) return;
    const revision = ++profileRevision.current;
    const current = () => active() && profileRevision.current === revision;
    if (!clinicPet) {
      try {
        const saved = await petsApi.getById(String(pet.id), token);
        if (current()) { setPet({ ...saved, source: 'account' }); setError(''); }
      } catch (failure: any) { if (current()) setError(failure.message || 'Unable to refresh this profile.'); }
      return;
    }
    setLoading(true);
    try {
      const [rows, care, activity] = await Promise.all([ownerSharedRecordsApi.list(token), ownerCareApi.overview(token), ownerCareApi.medicalActivity(String(pet.id), token)]);
      if (current()) {
        const saved = care.clinicPets.find((p: any) => String(p.id) === String(pet.id));
        if (!saved) throw new Error('Pet not found in your account.');
        setPet({ ...saved, source: 'clinic' });
        setClinicActivity(activity.records);
        setShares(rows.filter((b: any) => String(b.petId) === String(pet.id)).sort((a: any,b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())); setError('');
      }
    } catch (failure: any) { if (current()) setError(failure.message || 'Unable to load shared records.'); }
    finally { if (active()) setLoading(false); }
  }, [token, clinicPet, pet?.id]);
  useFocusEffect(useCallback(() => { let active = true; void load(() => active); return () => { active = false; }; }, [load]));
  const s = styles(tc, isDark, fontLoaded);
  const accent = isDark ? colors.eucalyptus : GREEN;
  const icon = (name: any, size = 21, color = tc.text) => <Ionicons name={name} size={size} color={color} />;
  const main = (screen: string) => navigation.navigate('Main', { screen });
  if (!pet) return <SafeAreaView style={s.safe}><Text style={s.body}>Choose a pet from Home.</Text><TouchableOpacity onPress={() => main('Home')}><Text style={s.link}>Go to Home</Text></TouchableOpacity></SafeAreaView>;
  const records = clinicPet ? clinicActivity : shares.flatMap(bundle => bundle.records.map((record: any) => ({ ...record, sharedAt: bundle.createdAt, clinicName: bundle.clinicName, key: `${bundle.id}-${record.id}` })));
  const visit = clinicActivity.find(record => record.type === 'visit');
  const latest = clinicPet ? visit ? { records: [visit], createdAt: visit.date } : null : shares[0];
  const reminders = clinicPet ? notifications.filter(n => String(n.petId) === String(pet.id) && !n.read) : [];
  const birthTime = new Date(pet.birth_date || '').getTime();
  const months = Number.isFinite(birthTime) ? Math.max(0, Math.floor((Date.now() - birthTime) / 2629800000)) : null;
  const age = months === null
    ? /^\d+(?:\.\d+)?$/.test(String(pet.age)) ? `${pet.age} ${Number(pet.age) === 1 ? 'year' : 'years'} old` : String(pet.age ?? '')
    : months < 12 ? months ? `${months} month${months === 1 ? '' : 's'} old` : 'Under 1 month old'
    : `${Math.floor(months / 12)} year${months < 24 ? '' : 's'} old`;
  const sex = pet.sex && pet.sex !== 'unknown' ? pet.sex.charAt(0).toUpperCase() + pet.sex.slice(1) : '';
  const photo = pet.photo_url || pet.photoUrl;
  const showRecords = () => navigation.navigate('HealthReport', { petId: pet.id, pet });
  const metrics = [
    { label: 'Allergies', value: pet.allergies, icon: 'shield-checkmark-outline' },
    { label: 'Condition', icon: 'clipboard-outline' },
    { label: 'Medication', icon: 'bandage-outline' },
    { label: 'Next Vaccine', icon: 'medkit-outline' },
  ] as const;

  return <SafeAreaView style={s.safe} edges={['left', 'right']}>
    <OwnerTabHeader title="Pet Profile" titleStyle={s.headerTitle} onBack={() => navigation.goBack()} panelOverlap={panelOverlap} />
    <View style={s.contentPanel}>
      <ScrollView contentContainerStyle={s.container}>
        <View style={s.hero}>
          <View style={s.petRow}>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={photo ? 'Change pet photo' : 'Upload pet photo'} onPress={uploadPhoto} disabled={uploading}>
              {photo ? <Image source={{ uri: photo }} style={s.photo} /> : <View style={s.photo}>{icon('paw-outline', 39, accent)}</View>}
              {uploading && <ActivityIndicator style={s.photoLoading} color={accent} />}
            </TouchableOpacity>
            <View style={s.petDetails}>
              <Text accessibilityRole="header" style={s.petName}>{pet.name}</Text>
              <Text style={s.body}>{pet.breed || 'Breed not recorded'}</Text>
              <Text style={s.body}>{[pet.species || 'Pet', sex, age].filter(Boolean).join(' ? ')}</Text>
              {!!pet.weight && <Text style={s.body}>{pet.weight} kg</Text>}
            </View>
          </View>
          <View style={s.actionRow}>
            <TouchableOpacity accessibilityRole="button" style={[s.outlineButton, s.splitButton]} onPress={openEdit}>
              <Text style={s.link}>Edit Profile</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" style={[s.fillButton, s.splitButton]} onPress={showQR} disabled={qrLoading}>
              {qrLoading ? <ActivityIndicator color={colors.white} /> : icon('qr-code-outline', 18, colors.white)}
              <Text style={s.whiteText}>{qrLoading ? 'Loading QR?' : 'Show Pet QR'}</Text>
            </TouchableOpacity>
          </View>
        </View>

        <Text accessibilityRole="header" style={s.heading}>Health Overview</Text>
        <View style={s.overview}>
          {metrics.map((item, index) => (
            <View key={item.label} style={[s.metric, index % 2 === 1 && s.metricDivider, index >= 2 && s.metricRowDivider]}>
              {icon(item.icon, 21, accent)}
              <View style={s.rowCopy}>
                <Text style={s.bold}>{item.label}</Text>
                <Text style={s.small}>{'value' in item && item.value ? item.value : 'Not recorded'}</Text>
              </View>
            </View>
          ))}
        </View>

        <Text accessibilityRole="header" style={s.heading}>Health Records</Text>
        <View style={s.recordsCard}>
          <View style={s.tabs} accessibilityRole="tablist">
            {['overview', 'history'].map(value => (
              <TouchableOpacity key={value} accessibilityRole="tab" accessibilityState={{ selected: tab === value }}
                onPress={() => setTab(value)} style={[s.tab, tab === value && s.activeTab]}>
                <Text style={tab === value ? s.link : s.tabText}>{value === 'overview' ? 'Overview' : 'History'}</Text>
              </TouchableOpacity>
            ))}
          </View>
          {loading ? <ActivityIndicator color={accent} style={s.recordsStatus} /> : error ? (
            <TouchableOpacity accessibilityRole="button" onPress={() => void load()} style={s.recordsStatus}>
              <Text style={s.body}>{error} Tap to retry.</Text>
            </TouchableOpacity>
          ) : tab === 'overview' ? (
            <TouchableOpacity accessibilityRole={latest ? 'button' : undefined} disabled={!latest} style={s.recordRow}
              onPress={() => Toast.show({ type: 'info', text1: 'Latest Consultation', text2: latest ? `${latest.records[0].title} ? ${dateLabel(latest.createdAt)}` : undefined, visibilityTime: 4500 })}>
              <View style={s.rowCopy}>
                <Text style={s.bold}>Latest Consultation</Text>
                <Text style={s.small}>{latest ? latest.records[0].title : 'No completed consultation yet.'}</Text>
                {!!latest && <Text style={s.small}>{dateLabel(latest.createdAt)}</Text>}
              </View>
              {!!latest && icon('chevron-forward', 16, accent)}
            </TouchableOpacity>
          ) : records.length ? records.map(record => (
            <TouchableOpacity key={record.key} accessibilityRole="button" style={s.recordRow}
              onPress={() => navigation.navigate('HealthRecordDetails', { petId: String(pet.id), recordKey: String(record.key), petName: pet.name,
                record: { ...record, origin: record.origin || (clinicPet ? 'clinic' : 'shared'), clinicName: record.clinicName || pet.clinic_name, sharedBy: record.sharedBy, sharedAt: record.sharedAt, dateIsShared: record.dateIsShared } })}>
              <View style={s.rowCopy}><Text style={s.bold}>{record.title}</Text><Text style={s.small}>{record.category} ? {dateLabel(record.date || record.sharedAt)}</Text></View>
              {icon('chevron-forward', 16, accent)}
            </TouchableOpacity>
          )) : <Text style={[s.body, s.recordsStatus]}>No clinic health history yet.</Text>}
          <TouchableOpacity accessibilityRole="button" style={[s.recordRow, s.reportRow]} onPress={showRecords}>
            <View style={s.rowCopy}><Text style={s.bold}>Complete Health Report</Text><Text style={s.small}>View all medical records, results, and files.</Text></View>
            {icon('chevron-forward', 18, accent)}
          </TouchableOpacity>
        </View>

        <Text accessibilityRole="header" style={s.heading}>Care Reminders</Text>
        {reminders.length ? reminders.map(reminder => (
          <TouchableOpacity key={reminder.id} accessibilityRole="button" style={s.reminder}
            onPress={() => isDiseaseAlert(reminder) ? main('Alerts') : navigation.navigate('Notifications')}>
            {icon('notifications-outline', 19, accent)}
            <View style={s.rowCopy}><Text style={s.bold}>{reminder.title}</Text><Text style={s.small}>{reminder.message}</Text></View>
            {icon('chevron-forward', 16, accent)}
          </TouchableOpacity>
        )) : (
          <TouchableOpacity accessibilityRole="button" style={s.reminder} onPress={() => navigation.navigate('Notifications')}>
            {icon('notifications-outline', 19, accent)}
            <Text style={[s.small, s.rowCopy]}>No clinic reminders for this pet.</Text>
            {icon('chevron-forward', 16, accent)}
          </TouchableOpacity>
        )}
        <View style={s.footerActions}>
          <TouchableOpacity accessibilityRole="button" style={s.fillButton} onPress={() => navigation.navigate('ReportSymptoms', { petId: pet.id, pet })}>
            {icon('add-circle-outline', 18, colors.white)}<Text style={s.whiteText}>Report Symptoms</Text>
          </TouchableOpacity>
          {clinicPet && <TouchableOpacity accessibilityRole="button" style={s.outlineButton}
            onPress={() => navigation.navigate('BookAppointment', { clinicPetId: String(pet.id), clinicId: String(pet.clinic_id) })}>
            {icon('calendar-outline', 18, accent)}<Text style={s.link}>Request Appointment</Text>
          </TouchableOpacity>}
        </View>
      </ScrollView>
    </View>
    <View style={[s.bottomBar, { paddingBottom: Math.max(7, insets.bottom) }]}>
      {['Home', 'Appointments', 'Alerts', 'Profile'].map(screen => (
        <TouchableOpacity key={screen} accessibilityRole="tab" accessibilityState={{ selected: screen === 'Home' }} style={s.bottomItem} onPress={() => main(screen)}>
          <View style={[s.bottomIcon, screen === 'Home' && s.selectedIcon]}><NavigationIcon name={screen} color={screen === 'Home' ? accent : tc.text} /></View>
          <Text style={[s.bottomLabel, screen === 'Home' && s.activeBottomLabel]}>{screen}</Text>
          {screen === 'Home' && <View style={s.activeUnderline} />}
        </TouchableOpacity>
      ))}
    </View>
    <Modal visible={!!qr} transparent animationType="fade" onRequestClose={() => setQr(null)}><View style={s.backdrop}><View style={s.sheet}><View style={s.sheetHeader}><Text style={[s.heading, { flex: 1, marginRight: 8 }]}>{pet.name} · Medical-history QR</Text><TouchableOpacity accessibilityLabel="Close pet QR" onPress={() => setQr(null)} style={s.iconButton}>{icon('close', 24)}</TouchableOpacity></View><Text style={s.body}>Ask your doctor to scan this in Patient Records. You will receive a request in Notifications to allow or decline sharing.</Text><View style={{ alignItems: 'center', padding: 20 }}>{qr && new Date(qr.expiresAt).getTime() > now ? <View style={{ backgroundColor: colors.white, padding: 16 }}><QRCode value={qr.value} size={220} /></View> : <Text style={s.bold}>This QR has expired. Generate a new code.</Text>}</View><Text style={s.small}>No medical information is stored in this QR. Your approval is required. The code expires in {qr ? Math.max(0,Math.ceil((new Date(qr.expiresAt).getTime()-now)/1000)) : 0} seconds.</Text><TouchableOpacity style={[s.fillButton, s.modalAction]} disabled={qrLoading} onPress={showQR}><Text style={s.whiteText}>{qrLoading ? 'Generating...' : 'Generate new QR'}</Text></TouchableOpacity><TouchableOpacity style={[s.outlineButton, s.modalAction]} onPress={() => { setQr(null); navigation.navigate('Notifications'); }}><Text style={s.link}>View access requests</Text></TouchableOpacity></View></View></Modal>
    <Modal visible={!!sheet} transparent animationType="slide" onRequestClose={() => setSheet(null)}><View style={s.backdrop}><View style={s.sheet}><View style={s.sheetHeader}><Text style={s.heading}>{sheet?.title}</Text><TouchableOpacity accessibilityLabel="Close details" onPress={() => setSheet(null)} style={s.iconButton}>{icon('close', 24)}</TouchableOpacity></View><ScrollView><Text style={s.body}>{sheet?.body}</Text></ScrollView><TouchableOpacity style={[s.fillButton, s.modalAction]} onPress={() => setSheet(null)}><Text style={s.whiteText}>Done</Text></TouchableOpacity></View></View></Modal>
  </SafeAreaView>;
}
const styles = (tc: typeof colors.light, dark: boolean, fontLoaded: boolean) => {
  const ink = dark ? tc.text : colors.ink;
  const accent = dark ? colors.eucalyptus : GREEN;
  const bold = fontLoaded ? { fontFamily: 'PetLayaProfileBold', fontWeight: 'normal' as const } : { fontWeight: '700' as const };
  const shadow = { shadowColor: colors.ink, shadowOpacity: 0.08, shadowOffset: { width: 0, height: 2 }, shadowRadius: 5, elevation: 2 };
  const card = { backgroundColor: tc.surface, borderWidth: 1, borderColor: tc.border, borderRadius: 13 };
  const button = {
    minHeight: 44, borderRadius: 12, flexDirection: 'row' as const, alignItems: 'center' as const,
    justifyContent: 'center' as const, gap: 8, paddingVertical: 9, paddingHorizontal: 10,
  };
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: tc.background },
    headerTitle: { ...bold, fontSize: 22 },
    contentPanel: { ...roundedScreenPanel, marginTop: -panelOverlap, backgroundColor: tc.background },
    container: { paddingHorizontal: 14, paddingTop: 11, paddingBottom: 20 },
    hero: { ...card, ...shadow, borderRadius: 16, padding: 14 },
    petRow: { flexDirection: 'row', gap: 15, alignItems: 'center', marginBottom: 13 },
    photo: { width: 102, height: 96, borderRadius: 14, backgroundColor: dark ? tc.background : colors.primarySoft, justifyContent: 'center', alignItems: 'center' },
    photoLoading: { position: 'absolute', top: '40%', alignSelf: 'center' },
    petDetails: { flex: 1 },
    petName: { ...bold, fontSize: 24, lineHeight: 29, color: ink, marginBottom: 4 },
    body: { color: tc.textSecondary, fontSize: 14, lineHeight: 19 },
    small: { color: tc.textMuted, fontSize: 13, lineHeight: 18 },
    bold: { ...bold, color: tc.text, fontSize: 15, lineHeight: 20 },
    heading: { ...bold, color: ink, fontSize: 19, lineHeight: 24, marginTop: 15, marginBottom: 8 },
    actionRow: { flexDirection: 'row', gap: 9 },
    splitButton: { flex: 1 },
    fillButton: { ...button, backgroundColor: colors.primaryHover },
    outlineButton: { ...button, borderWidth: 1, borderColor: accent, backgroundColor: tc.surface },
    link: { ...bold, color: accent, fontSize: 14, lineHeight: 19, textAlign: 'center' },
    whiteText: { ...bold, color: colors.white, fontSize: 14, lineHeight: 19, textAlign: 'center' },
    overview: { ...card, flexDirection: 'row', flexWrap: 'wrap', padding: 6 },
    metric: { width: '50%', minHeight: 53, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, paddingVertical: 7 },
    metricRowDivider: { borderTopWidth: 1, borderColor: tc.border },
    metricDivider: { borderLeftWidth: 1, borderColor: tc.border },
    rowCopy: { flex: 1, minWidth: 0 },
    recordsCard: { ...card, ...shadow, padding: 8 },
    tabs: { flexDirection: 'row', borderRadius: 11, backgroundColor: dark ? colors.primarySoftDark : colors.primarySoft, padding: 3, marginBottom: 4 },
    tab: { flex: 1, minHeight: 36, justifyContent: 'center', paddingVertical: 5, alignItems: 'center', borderRadius: 9 },
    activeTab: { backgroundColor: tc.surface },
    tabText: { color: ink, fontSize: 14, lineHeight: 19 },
    recordRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 9, paddingHorizontal: 9 },
    reportRow: { borderTopWidth: 1, borderColor: tc.border },
    recordsStatus: { padding: 9 },
    reminder: { ...card, flexDirection: 'row', gap: 9, alignItems: 'center', paddingHorizontal: 12, paddingVertical: 8, minHeight: 44, marginBottom: 5 },
    footerActions: { gap: 8, marginTop: 12 },
    bottomBar: { flexDirection: 'row', backgroundColor: tc.surface, borderTopWidth: 1, borderColor: tc.border, paddingTop: 6 },
    bottomItem: { flex: 1, minHeight: 48, alignItems: 'center', gap: 2 },
    bottomIcon: { width: 47, height: 26, alignItems: 'center', justifyContent: 'center', borderRadius: 18 },
    selectedIcon: { backgroundColor: dark ? colors.primarySoftDark : colors.primarySoft },
    activeUnderline: { width: 40, height: 3, borderRadius: 2, backgroundColor: accent },
    bottomLabel: { fontSize: 12, color: ink },
    activeBottomLabel: { ...bold, color: accent },
    backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
    sheet: { backgroundColor: tc.surface, padding: 20, paddingBottom: 30, borderTopLeftRadius: 22, borderTopRightRadius: 22, maxHeight: '80%' },
    sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    iconButton: { padding: 10 },
    modalAction: { marginTop: 7 },
  });
};
