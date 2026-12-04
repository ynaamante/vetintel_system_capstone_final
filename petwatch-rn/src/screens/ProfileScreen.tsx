import OwnerTabHeader from '../components/OwnerTabHeader';
import { roundedScreenPanel } from '../components/HeaderSurface';
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, Modal, Switch, ActivityIndicator, Image, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import Toast from 'react-native-toast-message';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { colors, radius } from '../theme/colors';
import { useFocusEffect } from '@react-navigation/native';
import { ownerCareApi } from '../services/api';

export default function ProfileScreen({ navigation, route }: any) {
  const { colors: tc, isDark, toggleTheme } = useTheme();
  const { logout, userEmail, userName, user, token } = useAuth();
  const [privacyModal, setPrivacyModal] = useState(false);
  const [helpModal, setHelpModal] = useState(false);
  const [notifs, setNotifs] = useState({ vaccination: true, appointments: true, deworming: true, outbreaks: true, tips: false });
  const [editForm, setEditForm] = useState({ name: userName || '', email: userEmail || '', phone: '', alternatePhone: '', houseUnit: '', street: '', barangay: '', city: '', province: '', postalCode: '', preferredContactMethod: 'Email', photoUri: '' });
  const { width, fontScale } = useWindowDimensions();
  const s = styles(tc, isDark);
  const stackEditAction = width < 350 || fontScale > 1.25;
  const accent = isDark ? colors.eucalyptus : colors.primary;
  const ink = isDark ? tc.text : colors.ink;
  const signOutColor = isDark ? colors.dangerTextDark : colors.danger;
  const [clinics, setClinics] = useState<{id: string; name: string}[]>([]);
  const [clinicError, setClinicError] = useState('');
  const [logoutConfirm, setLogoutConfirm] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  useEffect(() => {
    const updated = route.params?.updatedProfile;
    if (!updated) return;
    setEditForm((current: any) => ({ ...current, ...updated }));
    navigation.setParams({ updatedProfile: undefined });
  }, [navigation, route.params?.updatedProfile]);
  useEffect(() => {
    const updated = route.params?.updatedNotificationPreferences;
    if (!updated) return;
    setNotifs((current: any) => ({ ...current, ...updated }));
    navigation.setParams({ updatedNotificationPreferences: undefined });
  }, [navigation, route.params?.updatedNotificationPreferences]);
  useFocusEffect(useCallback(() => {
    let active = true;
    if (token) ownerCareApi.overview(token).then(data => {
      if (!active) return;
      const linked = new Map<string, {id: string; name: string}>();
      data.clinicPets.forEach((pet: any) => { if (pet.clinic_id) linked.set(String(pet.clinic_id), {id: String(pet.clinic_id), name: pet.clinic_name}); });
      setClinics([...linked.values()]); setClinicError('');
    }).catch(() => { if (active) setClinicError('Unable to load linked clinics.'); });
    return () => { active = false; };
  }, [token]));

  const doLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    setLogoutConfirm(false);
    await logout();
    Toast.show({ type: 'success', text1: 'Logged out successfully' });
    setLoggingOut(false);
  };

  const menuItem = (icon: keyof typeof Ionicons.glyphMap, label: string, onPress: () => void, last = false) => (
    <TouchableOpacity accessibilityRole="button" style={[s.menuItem, !last && s.rowDivider]} onPress={onPress}>
      <Ionicons name={icon} size={19} color={ink} style={s.menuIcon} />
      <Text style={s.menuLabel}>{label}</Text>
      <Ionicons name="chevron-forward" size={16} color={ink} />
    </TouchableOpacity>
  );
  const displayName = editForm.name || userName || 'Pet owner';
  const initials = displayName.split(' ').filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase();

  return (
    <SafeAreaView style={s.safe} edges={['left', 'right']}>
      <OwnerTabHeader title="Profile" panelOverlap={roundedScreenPanel.borderTopLeftRadius} />
      <View style={s.panel}>
        <ScrollView contentContainerStyle={s.container}>
          <View style={[s.profileCard, stackEditAction && s.stackedCard]}>
            <View style={[s.identity, stackEditAction && s.stackedIdentity]}>
              <View style={s.avatar}>
                {editForm.photoUri ? <Image source={{ uri: editForm.photoUri }} style={s.avatarImage} /> : <Text style={s.avatarText}>{initials}</Text>}
              </View>
              <View style={s.accountInfo}>
                <Text style={s.name}>{displayName}</Text>
                <View style={s.contactRow}>
                  <Ionicons name="mail-outline" size={14} color={ink} />
                  <Text style={s.contactText}>{editForm.email || userEmail || 'Email not recorded'}</Text>
                </View>
                <View style={s.contactRow}>
                  <Ionicons name="call-outline" size={14} color={ink} />
                  <Text style={s.contactText}>{editForm.phone || 'Phone not recorded'}</Text>
                </View>
              </View>
            </View>
            <TouchableOpacity accessibilityRole="button" style={s.editProfileBtn} onPress={() => navigation.navigate('EditProfile', { profile: editForm })}>
              <Ionicons name="pencil-outline" size={15} color={accent} /><Text style={s.editProfileText}>Edit Profile</Text>
            </TouchableOpacity>
          </View>

          <Text accessibilityRole="header" style={s.sectionTitle}>My Veterinary Clinics</Text>
          {clinics.length > 0 ? clinics.map(clinic => (
            <TouchableOpacity key={clinic.id} accessibilityRole="button" accessibilityLabel={`Manage ${clinic.name}`}
              style={s.clinicCard} onPress={() => navigation.navigate('NearbyClinicsFromProfile')}>
              <View style={s.clinicCopy}>
                <Text style={s.clinicName}>{clinic.name}</Text>
                <View style={s.connected}><View style={s.connectedDot} /><Text style={s.clinicLabel}>Connected</Text></View>
              </View>
              <Text style={s.manage}>Manage</Text>
              <Ionicons name="chevron-forward" size={17} color={ink} />
            </TouchableOpacity>
          )) : (
            <TouchableOpacity accessibilityRole="button" style={s.clinicCard} onPress={() => navigation.navigate('NearbyClinicsFromProfile')}>
              <Ionicons name="location-outline" size={19} color={accent} />
              <Text style={s.menuLabel}>{clinicError || 'Find a veterinary clinic'}</Text>
              <Ionicons name="chevron-forward" size={17} color={ink} />
            </TouchableOpacity>
          )}

          <Text accessibilityRole="header" style={s.sectionTitle}>Account &amp; Privacy</Text>
          <View style={s.menuCard}>
            {menuItem('person-outline', 'Personal & Contact Information', () => navigation.navigate('PersonalContactInformation', { profile: { ...(user as any), ...editForm } }))}
            {menuItem('notifications-outline', 'Notification Preferences', () => navigation.navigate('NotificationPreferences', { preferences: notifs }))}
            {menuItem('shield-checkmark-outline', 'Privacy & Sharing Permissions', () => setPrivacyModal(true))}
            {menuItem('card-outline', 'Billing History', () => Toast.show({ type: 'info', text1: 'Billing history', text2: 'Contact your clinic for billing records.' }), true)}
          </View>

          <Text accessibilityRole="header" style={s.sectionTitle}>Preferences &amp; Support</Text>
          <View style={s.menuCard}>
            <View style={[s.menuItem, s.rowDivider]}>
              <Ionicons name="moon-outline" size={21} color={ink} style={s.menuIcon} />
              <View style={s.darkModeCopy}>
                <Text style={s.darkModeTitle}>Dark Mode</Text>
                <Text style={s.darkModeDescription}>Switch between light and dark themes.</Text>
              </View>
              <Switch accessibilityLabel="Dark Mode" value={isDark} onValueChange={toggleTheme} trackColor={{ false: tc.border, true: colors.primary }} thumbColor={colors.white} />
            </View>
            {menuItem('help-circle-outline', 'Help & Support', () => setHelpModal(true))}
            {menuItem('information-circle-outline', 'About PetLaya', () => Toast.show({ type: 'info', text1: 'PetLaya v1.0.0' }), true)}
          </View>

          <View style={s.signOutArea}>
            <TouchableOpacity accessibilityRole="button" style={s.signOut} onPress={() => setLogoutConfirm(true)}>
              <Ionicons name="log-out-outline" size={22} color={signOutColor} /><Text style={s.signOutText}>Sign Out</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </View>
      <Modal visible={logoutConfirm} transparent animationType="fade" onRequestClose={() => setLogoutConfirm(false)}><View style={[s.modalOverlay, { justifyContent: 'center', padding: 22 }]}><View style={[s.modalBox, { borderRadius: 18 }]}><Text style={s.modalTitle}>Sign out?</Text><Text style={s.modalBody}>You’ll need to sign in again to access your account.</Text><TouchableOpacity disabled={loggingOut} style={s.modalBtn} onPress={() => { void doLogout(); }}>{loggingOut ? <ActivityIndicator color={colors.white} /> : <Text style={s.modalBtnText}>Sign Out</Text>}</TouchableOpacity><TouchableOpacity disabled={loggingOut} style={s.modalCancel} onPress={() => setLogoutConfirm(false)}><Text style={s.modalCancelText}>Cancel</Text></TouchableOpacity></View></View></Modal>

      <Modal visible={privacyModal} transparent animationType="slide" onRequestClose={() => setPrivacyModal(false)}>
        <View style={s.modalOverlay}>
          <View style={s.modalBox}>
            <Text style={s.modalTitle}>Privacy Settings</Text>
            <Text style={s.modalBody}>Your pet health data is stored securely on your device. PetWatch does not share your personal information with third parties without your consent.</Text>
            <TouchableOpacity style={[s.outlineBtn, { marginBottom: 10 }]}><Text style={s.outlineBtnText}>Download My Data</Text></TouchableOpacity>
            <TouchableOpacity style={s.dangerBtn}><Text style={s.dangerBtnText}>Delete All Data</Text></TouchableOpacity>
            <TouchableOpacity style={s.modalCancel} onPress={() => setPrivacyModal(false)}><Text style={s.modalCancelText}>Close</Text></TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Help Modal */}
      <Modal visible={helpModal} transparent animationType="slide">
        <View style={s.modalOverlay}>
          <View style={s.modalBox}>
            <Text style={s.modalTitle}>Help & FAQ</Text>
            {[
              { q: 'How do I add a pet?', a: 'Go to Home and tap "Add Pet" or use the quick action card.' },
              { q: 'How are vaccination reminders sent?', a: 'PetWatch sends push notifications 30 days before a vaccine is due.' },
              { q: 'Can I track multiple pets?', a: 'Yes! You can add as many pets as you need.' },
              { q: 'Is my data backed up?', a: 'Data is stored locally. Export your health reports to share with your vet.' },
            ].map((item, i) => (
              <View key={i} style={s.faqItem}>
                <Text style={s.faqQ}>{item.q}</Text>
                <Text style={s.faqA}>{item.a}</Text>
              </View>
            ))}
            <TouchableOpacity style={s.modalBtn} onPress={() => setHelpModal(false)}><Text style={s.modalBtnText}>Close</Text></TouchableOpacity>
          </View>
        </View>
      </Modal>

    </SafeAreaView>
  );
}

const styles = (tc: typeof colors.light, isDark: boolean) => {
  const ink = isDark ? tc.text : colors.ink;
  const accent = isDark ? colors.eucalyptus : colors.primary;
  const danger = isDark ? colors.dangerTextDark : colors.danger;
  const card = {
    backgroundColor: tc.surface, borderWidth: 1, borderColor: tc.border, borderRadius: 12,
    shadowColor: colors.ink, shadowOpacity: 0.09, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, elevation: 2,
  };
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: tc.background },
    panel: { ...roundedScreenPanel, marginTop: -roundedScreenPanel.borderTopLeftRadius, backgroundColor: tc.background },
    container: { flexGrow: 1, paddingHorizontal: 14, paddingTop: 14, paddingBottom: 16 },
    profileCard: { ...card, flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, marginBottom: 16 },
    stackedCard: { flexDirection: 'column', alignItems: 'stretch' },
    identity: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 },
    stackedIdentity: { flex: 0 },
    avatar: { width: 60, height: 60, borderRadius: 30, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
    avatarImage: { width: '100%', height: '100%' },
    avatarText: { fontSize: 23, fontWeight: '700', color: colors.white },
    accountInfo: { flex: 1, borderLeftWidth: 1, borderColor: tc.border, paddingLeft: 10 },
    name: { color: ink, fontSize: 17, fontWeight: '800' },
    contactRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 3 },
    contactText: { flex: 1, color: tc.textSecondary, fontSize: 12, lineHeight: 17 },
    editProfileBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, borderWidth: 1, borderColor: accent, borderRadius: 7, paddingHorizontal: 8, paddingVertical: 8 },
    editProfileText: { color: accent, fontSize: 12, fontWeight: '700' },
    sectionTitle: { color: ink, fontSize: 18, fontWeight: '800', marginBottom: 8 },
    clinicCard: { ...card, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 12, marginBottom: 16 },
    clinicCopy: { flex: 1 },
    clinicName: { color: ink, fontSize: 16, fontWeight: '700' },
    connected: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', backgroundColor: colors.successBg, borderRadius: 10, paddingHorizontal: 7, paddingVertical: 2, marginTop: 3 },
    connectedDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.success },
    clinicLabel: { color: colors.successText, fontSize: 11, fontWeight: '600' },
    manage: { color: accent, fontSize: 13, fontWeight: '700' },
    menuCard: { ...card, paddingHorizontal: 10, marginBottom: 16 },
    menuItem: { flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingVertical: 8, paddingHorizontal: 5, gap: 12 },
    rowDivider: { borderBottomWidth: 1, borderColor: tc.border },
    menuIcon: { width: 24, textAlign: 'center' },
    menuLabel: { flex: 1, fontSize: 14, color: tc.text },
    darkModeCopy: { flex: 1 },
    darkModeTitle: { color: ink, fontSize: 14, lineHeight: 19, fontWeight: '700' },
    darkModeDescription: { color: tc.textMuted, fontSize: 12, lineHeight: 16 },
    signOutArea: { marginTop: 'auto', paddingTop: 6 },
    signOut: { minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1, borderColor: danger, borderRadius: 10, backgroundColor: isDark ? tc.surface : colors.dangerBg },
    signOutText: { color: danger, fontSize: 15, fontWeight: '700' },
    modalOverlay: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
    modalBox: { backgroundColor: tc.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 24 },
    modalTitle: { fontSize: 18, fontWeight: '700', color: tc.text, marginBottom: 16 },
    modalBody: { fontSize: 14, color: tc.textSecondary, lineHeight: 20, marginBottom: 16 },
    faqItem: { marginBottom: 14 },
    faqQ: { fontSize: 14, fontWeight: '700', color: tc.text, marginBottom: 4 },
    faqA: { fontSize: 13, color: tc.textSecondary, lineHeight: 18 },
    modalBtn: { backgroundColor: colors.primary, borderRadius: radius.md, paddingVertical: 12, alignItems: 'center', marginTop: 16 },
    modalBtnText: { color: colors.white, fontSize: 15, fontWeight: '600' },
    outlineBtn: { borderWidth: 1, borderColor: tc.border, borderRadius: radius.md, paddingVertical: 12, alignItems: 'center' },
    outlineBtnText: { fontSize: 14, color: tc.text },
    dangerBtn: { borderWidth: 1, borderColor: colors.danger, borderRadius: radius.md, paddingVertical: 12, alignItems: 'center' },
    dangerBtnText: { fontSize: 14, color: colors.danger },
    modalCancel: { alignItems: 'center', marginTop: 14 },
    modalCancelText: { fontSize: 14, color: tc.textSecondary },
  });
};
