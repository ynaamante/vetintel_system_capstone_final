import AppHeader from '../components/AppHeader';
import { roundedScreenPanel } from '../components/HeaderSurface';
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, Image } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { colors } from '../theme/colors';
import { dateLabel, statusLabel } from '../utils/ownerCare';

export default function AppointmentDetailsScreen({ route, navigation }: any) {
  const appointment = route.params?.appointment;
  const pet = route.params?.pet;
  const { colors: tc, isDark } = useTheme();
  const { userName } = useAuth();
  const insets = useSafeAreaInsets();
  const status = appointment?.status || '';
  const pending = ['pending', 'pending_confirmation'].includes(status);
  const palette = pending ? { background: colors.warningBg, text: colors.warningText }
    : ['cancelled', 'canceled', 'no_show'].includes(status) ? { background: colors.dangerBg, text: colors.dangerText }
      : { background: colors.successBg, text: colors.successText };
  const time = appointment?.start_time ? new Date(appointment.start_time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
  const s = styles(tc, isDark);

  return <SafeAreaView style={s.safe} edges={['top', 'left', 'right']}>
    <AppHeader title="Appointment Details" subtitle={appointment?.reason || 'Clinic appointment'} onBack={() => navigation.goBack()} showActions={false} />
    <ScrollView style={s.panel} contentContainerStyle={s.content}>
      <View style={s.summaryCard}>
        <View style={s.summaryTop}><View style={{ flex: 1 }}><Text style={s.summaryLabel}>Service</Text><Text style={s.summaryService}>{appointment?.reason || 'Clinic appointment'}</Text></View><View style={[s.badge, { backgroundColor: palette.background }]}><View style={[s.dot, { backgroundColor: palette.text }]} /><Text style={[s.badgeText, { color: palette.text }]}>{statusLabel(status)}</Text></View></View>
        <View style={s.divider} />
        <View style={s.dateTimeRow}><View style={s.dateTimeCard}><Ionicons name="calendar-outline" size={25} color={colors.deepForest} /><View><Text style={s.detailLabel}>Date</Text><Text style={s.detailValue}>{appointment?.start_time ? dateLabel(appointment.start_time) : 'Not available'}</Text></View></View><View style={s.dateTimeCard}><Ionicons name="time-outline" size={26} color={colors.deepForest} /><View><Text style={s.detailLabel}>Time</Text><Text style={s.detailValue}>{time || 'Not available'}</Text></View></View></View>
      </View>
      <Text style={s.sectionTitle}>Pet Information</Text>
      <View style={s.petCard}>{pet?.photo_url ? <Image source={{ uri: pet.photo_url }} style={s.petPhoto} /> : <View style={s.petPhoto}><Ionicons name="paw-outline" size={28} color={colors.primary} /></View>}<View style={{ flex: 1 }}><Text style={s.petName}>{pet?.name || appointment?.pet || 'Your pet'}</Text><Text style={s.petText}>{[pet?.species, pet?.breed].filter(Boolean).join(' · ') || 'Pet details unavailable'}</Text><Text style={s.petText}>Owner: {userName || 'Pet owner'}</Text></View></View>
      <Text style={s.sectionTitle}>Clinic Information</Text>
      <View style={s.clinicCard}><Text style={s.clinicName}>{appointment?.clinic_name || 'Clinic details unavailable'}</Text>{!!appointment?.practitioner && <Text style={s.petText}>Veterinarian: {appointment.practitioner}</Text>}</View>
      <Text style={s.sectionTitle}>Appointment Instructions</Text>
      <View style={s.instructionCard}><Ionicons name="information-circle-outline" size={24} color={colors.primary} /><Text style={s.instructionText}>For changes or cancellations, contact your clinic.</Text></View>
      {pending && <Text style={s.pendingText}>Your clinic will confirm the requested time.</Text>}
    </ScrollView>
    <View style={[s.footer, { paddingBottom: Math.max(10, insets.bottom) }]}><TouchableOpacity style={s.doneButton} onPress={() => navigation.goBack()}><Text style={s.doneText}>Done</Text></TouchableOpacity></View>
  </SafeAreaView>;
}

const styles = (tc: any, dark: boolean) => StyleSheet.create({
  safe: { flex: 1, backgroundColor: tc.background }, panel: { ...roundedScreenPanel, backgroundColor: tc.background }, content: { paddingHorizontal: 18, paddingTop: 22, paddingBottom: 18 },
  summaryCard: { backgroundColor: dark ? tc.surface : '#DDF4F1', borderRadius: 16, padding: 16, marginBottom: 12 }, summaryTop: { flexDirection: 'row', alignItems: 'center', gap: 10 }, summaryLabel: { color: colors.deepForest, fontSize: 14, lineHeight: 20 }, summaryService: { color: tc.text, fontSize: 22, lineHeight: 29, fontWeight: '800' }, badge: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 16, paddingHorizontal: 10, paddingVertical: 7 }, dot: { width: 8, height: 8, borderRadius: 4 }, badgeText: { fontSize: 12, fontWeight: '700' }, divider: { height: 1, backgroundColor: dark ? tc.border : '#B5DCD7', marginVertical: 13 }, dateTimeRow: { flexDirection: 'row', gap: 10 }, dateTimeCard: { flex: 1, minHeight: 70, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: dark ? tc.background : '#CBEAE6', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 9 }, detailLabel: { color: colors.deepForest, fontSize: 13, lineHeight: 18 }, detailValue: { color: tc.text, fontSize: 15, lineHeight: 21, fontWeight: '700' },
  sectionTitle: { color: tc.text, fontSize: 17, lineHeight: 23, fontWeight: '800', marginTop: 8, marginBottom: 7 }, petCard: { minHeight: 88, flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 15, borderWidth: 1, borderColor: dark ? tc.border : '#B9DFDB', backgroundColor: dark ? tc.surface : '#DDF4F1', padding: 10, marginBottom: 10 }, petPhoto: { width: 72, height: 72, borderRadius: 13, overflow: 'hidden', backgroundColor: dark ? tc.background : colors.white, alignItems: 'center', justifyContent: 'center' }, petName: { color: tc.text, fontSize: 18, lineHeight: 24, fontWeight: '800' }, petText: { color: tc.textSecondary, fontSize: 13, lineHeight: 19 }, clinicCard: { minHeight: 58, justifyContent: 'center', borderRadius: 15, backgroundColor: dark ? tc.surface : '#DDF4F1', paddingHorizontal: 15, paddingVertical: 11, marginBottom: 10 }, clinicName: { color: tc.text, fontSize: 17, fontWeight: '700' }, instructionCard: { minHeight: 66, flexDirection: 'row', alignItems: 'center', gap: 11, borderRadius: 15, backgroundColor: dark ? tc.surface : '#DDF4F1', paddingHorizontal: 13, paddingVertical: 11 }, instructionText: { flex: 1, color: tc.text, fontSize: 14, lineHeight: 20 }, pendingText: { color: tc.textSecondary, fontSize: 13, marginTop: 10 }, footer: { paddingHorizontal: 18, paddingTop: 10, paddingBottom: 10, backgroundColor: tc.background }, doneButton: { minHeight: 52, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: colors.primary }, doneText: { color: colors.white, fontSize: 17, fontWeight: '700' },
});
