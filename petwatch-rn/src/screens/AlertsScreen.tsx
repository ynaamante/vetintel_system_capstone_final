import AppHeader from '../components/AppHeader';
import OwnerTabHeader from '../components/OwnerTabHeader';
import { roundedScreenPanel } from '../components/HeaderSurface';
import React, { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useOwnerNotifications } from '../context/OwnerNotificationsContext';
import type { OwnerNotification } from '../services/api';
import { View, Text, TouchableOpacity, StyleSheet, FlatList, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Path } from 'react-native-svg';
import { format, parseISO } from 'date-fns';
import Toast from 'react-native-toast-message';
import { useTheme } from '../context/ThemeContext';
import { colors, spacing } from '../theme/colors';
import { useAuth } from '../context/AuthContext';
import { petSharingApi } from '../services/api';
import { DISEASE_GUIDE, guideForAdvisory } from '../data/diseaseGuides';


const GREEN = colors.primary;
type ReadFilter = 'all' | 'unread' | 'read';

export const isDiseaseAlert = (item: OwnerNotification) => /outbreak|disease|epidemic/i.test(item.type);
const typeIcon: Record<string, any> = { outbreak: 'warning-outline', vaccination: 'calendar-outline', appointment: 'calendar-outline', symptom: 'pulse-outline', deworming: 'calendar-outline' };
const sev = (s: string) => s === 'high' ? { bg: colors.dangerBg, border: colors.dangerBg, text: colors.dangerText, color: colors.danger } : s === 'moderate' ? { bg: colors.warningBg, border: colors.warningBg, text: colors.warningText, color: colors.warning } : { bg: colors.primarySoft, border: colors.primarySoft, text: colors.deepForest, color: colors.primary };

export default function AlertsScreen({ navigation, route }: any) {
  const { token } = useAuth();
  const [deciding, setDeciding] = useState<string | null>(null);
  const [readFilter, setReadFilter] = useState<ReadFilter>('all');
  const { colors: tc, isDark } = useTheme();
  const isNotifications = route.name === 'Notifications';
  const { notifications: list, loading, error, refresh, markRead: persistRead } = useOwnerNotifications();
  useFocusEffect(useCallback(() => { refresh(); }, [refresh]));
  const s = styles(tc, isDark);
  const relevant = list.filter(item => isNotifications ? !isDiseaseAlert(item) : isDiseaseAlert(item));
  const unread = relevant.filter(item => !item.read).length;
  const tabLabels = { all: `All (${relevant.length})`, unread: `Unread (${unread})`, read: `Read (${relevant.length - unread})` };
  const shown = relevant.filter(item => readFilter === 'all' || (readFilter === 'read' ? item.read : !item.read));
  const emptyMessage = readFilter === 'all'
    ? (isNotifications ? 'No clinic updates yet' : 'No pet alerts yet')
    : `No ${readFilter} ${isNotifications ? 'notifications' : 'alerts'}`;

  const markRead = async (id: string) => { try { await persistRead(id); Toast.show({ type: 'success', text1: 'Marked as read' }); } catch (failure: any) { Toast.show({ type: 'error', text1: failure.message || 'Unable to update notification' }); } };
  const decide = async (id: string, action: 'approve' | 'deny' | 'revoke') => {
    if (!token || deciding) return;
    setDeciding(id);
    try { await petSharingApi.decide(id, action, token); await refresh(); Toast.show({ type: 'success', text1: action === 'approve' ? 'History access allowed for 30 minutes' : action === 'deny' ? 'Request declined' : 'Access revoked' }); }
    catch (failure: any) { Toast.show({ type: 'error', text1: failure.message || 'Unable to update access.' }); }
    finally { setDeciding(null); }
  };

  const Card = ({ item }: { item: OwnerNotification }) => {
    const ss = sev(item.severity);
    return (
      <View style={s.card}>
        <View pointerEvents="none" style={s.cardWave} />
        <View style={s.iconColumn}><View style={s.alertIcon}><Ionicons name={typeIcon[item.type] || 'calendar-outline'} size={27} color={GREEN} /></View></View>
        <View style={s.cardDivider} />
        <View style={s.cardContent}>
          <View style={s.cardHeading}>
            <Text style={[s.cardTitle, { color: tc.text, flex: 1 }]}>{item.title}</Text>
            <View style={[s.badge, { backgroundColor: ss.bg }]}><Text style={[s.badgeText, { color: ss.text }]}>{item.severity}</Text></View>
          </View>
          <Text style={[s.cardMsg, { color: tc.textSecondary }]}>{item.message}</Text>
          {isDiseaseAlert(item) && (
            <TouchableOpacity accessibilityRole="button" style={s.guideButton}
              onPress={() => navigation.navigate('HealthTips', { category: DISEASE_GUIDE, guideId: guideForAdvisory(item.title), alertId: item.id })}>
              <Ionicons name="book-outline" size={17} color={isDark ? colors.eucalyptus : colors.primaryHover} />
              <Text style={s.guideLabel}>View Disease Guide</Text>
              <Ionicons name="chevron-forward" size={14} color={isDark ? colors.eucalyptus : colors.primaryHover} />
            </TouchableOpacity>
          )}
          {item.accessRequestId && <View style={{ marginBottom: 12 }}>
            <Text style={{ color: tc.text, fontWeight: '700', marginBottom: 8 }}>Access: {item.requestStatus}</Text>
            {item.requestStatus === 'pending' && <Text style={{ color: tc.text, marginBottom: 8 }}>Share vaccinations, completed consultations, diagnoses, treatments, and medications with this doctor for 30 minutes.</Text>}
            <View style={{ flexDirection: 'row', gap: 10 }}>{(item.requestStatus === 'pending' ? ['approve','deny'] : item.requestStatus === 'approved' ? ['revoke'] : []).map(action => <TouchableOpacity key={action} disabled={deciding !== null} onPress={() => decide(item.accessRequestId!, action as 'approve' | 'deny' | 'revoke')} style={{ padding: 12, borderRadius: 10, backgroundColor: action === 'approve' ? colors.primary : tc.border, opacity: deciding ? 0.5 : 1 }}><Text style={{ color: action === 'approve' ? colors.white : tc.text, fontWeight: '700' }}>{deciding === item.accessRequestId ? 'Updating...' : action === 'approve' ? 'Allow access' : action === 'deny' ? 'Decline' : 'Revoke access'}</Text></TouchableOpacity>)}</View>
          </View>}
          <View style={s.metaRow}>
            <View style={s.datePill}><Ionicons name="time-outline" size={15} color={GREEN} /><Text style={[s.date, { color: tc.text }]}>{format(parseISO(item.date), 'MMM d, yyyy · h:mm a')}</Text></View>
            {!item.read && <TouchableOpacity onPress={() => markRead(item.id)} style={s.markBtn}><Ionicons name="checkmark-circle-outline" size={16} color={ss.color} /><Text style={[s.markText, { color: ss.color }]}>Mark read</Text></TouchableOpacity>}
          </View>
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={s.safe} edges={isNotifications ? ['top', 'left', 'right'] : ['left', 'right']}>
      {isNotifications ? (
        <AppHeader title="Notifications" subtitle="Clinic updates, reminders, and access requests." onBack={() => navigation.goBack()} showNotifications={false} />
      ) : (
        <OwnerTabHeader title="Pet Alerts" subtitle="Disease updates from participating veterinary clinics." panelOverlap={roundedScreenPanel.borderTopLeftRadius} />
      )}
      <View style={[s.contentPanel, !isNotifications && s.alertsPanel]}>
        <View style={[s.tabRow, !isNotifications && s.alertTabs]} accessibilityRole="tablist">
          {(['all', 'unread', 'read'] as const).map(filter => (
            <TouchableOpacity key={filter} accessibilityRole="tab" accessibilityState={{ selected: readFilter === filter }}
              style={[s.tabBtn, readFilter === filter && s.tabBtnActive]} onPress={() => setReadFilter(filter)}>
              <Text style={[s.tabText, !isNotifications && s.alertTabText, readFilter === filter && s.tabTextActive]}>{tabLabels[filter]}</Text>
            </TouchableOpacity>
          ))}
        </View>
        {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
        <FlatList
          refreshing={loading}
          onRefresh={refresh}
          data={shown}
          keyExtractor={item => item.id}
          renderItem={({ item }) => <Card item={item} />}
          contentContainerStyle={[s.list, !isNotifications && !shown.length && s.emptyList]}
          ListEmptyComponent={isNotifications ? (
            <View style={s.empty}><Ionicons name="notifications-outline" size={48} color={tc.textMuted} /><Text style={s.emptyText}>{loading ? 'Loading…' : emptyMessage}</Text></View>
          ) : (
            <View style={s.alertEmpty}>
              {loading ? <ActivityIndicator color={isDark ? colors.eucalyptus : GREEN} accessibilityLabel="Loading pet alerts" /> : (
                <>
                  <View style={s.emptyIcon} accessible={false}>
                    <Svg width={65} height={65} viewBox="0 0 64 64" fill="none" stroke={isDark ? colors.eucalyptus : colors.primaryHover} strokeWidth={3.4} strokeLinecap="round" strokeLinejoin="round">
                      <Path d="M28 13c-10 0-17 8-17 18v6c0 5-2 7-5 12-1 2 0 3 2 3h40c2 0 3-1 2-3-3-5-5-7-5-12v-6c0-10-7-18-17-18ZM21 52a7 7 0 0 0 14 0M43 9l1-7M50 14l6-5M53 22h7" />
                    </Svg>
                  </View>
                  <Text accessibilityRole="header" style={s.alertEmptyTitle}>{error ? 'Pet alerts couldn’t load' : emptyMessage}</Text>
                  {!error && readFilter === 'all' && <Text style={s.alertEmptyDescription}>You’ll receive alerts here for rising or confirmed disease cases in your area.</Text>}
                </>
              )}
            </View>
          )}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = (tc: typeof colors.light, isDark: boolean) => StyleSheet.create({
  safe: { flex: 1, backgroundColor: tc.background }, contentPanel: { ...roundedScreenPanel, backgroundColor: isDark ? tc.background : colors.white, paddingTop: 14 }, headerRow: { flexDirection: 'row', alignItems: 'center' }, iconButton: { padding: 10 }, iconColumn: { width: 54, alignItems: 'center', paddingTop: 2 }, alertIcon: { width: 42, height: 42, borderRadius: 13, backgroundColor: isDark ? tc.background : '#E2F5F1', alignItems: 'center', justifyContent: 'center' }, cardDivider: { width: 1, alignSelf: 'stretch', marginHorizontal: 12, backgroundColor: isDark ? tc.border : '#D4E9E6' }, cardContent: { flex: 1 }, cardHeading: { flexDirection: 'row', alignItems: 'flex-start', gap: 7, marginBottom: 5 }, metaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginTop: 9 }, datePill: { flexDirection: 'row', alignItems: 'center', gap: 7, alignSelf: 'flex-start', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: isDark ? tc.background : '#E6F6F3' }, cardWave: { position: 'absolute', width: 190, height: 48, right: -34, bottom: -25, borderTopLeftRadius: 120, borderTopRightRadius: 80, backgroundColor: isDark ? 'rgba(19,122,118,0.13)' : 'rgba(125,211,195,0.18)', transform: [{ rotate: '-6deg' }] },
  alertsPanel: { marginTop: -roundedScreenPanel.borderTopLeftRadius },
  tabRow: { flexDirection: 'row', marginHorizontal: 16, marginTop: 0, backgroundColor: isDark ? tc.surface : colors.primarySoft, borderRadius: 13, padding: 4 },
  alertTabs: { marginHorizontal: 13, backgroundColor: isDark ? tc.surface : colors.headerStart },
  tabBtn: { flex: 1, minHeight: 40, paddingVertical: 9, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  tabBtnActive: { backgroundColor: GREEN },
  tabText: { fontSize: 14, color: tc.textSecondary, fontWeight: '600' },
  alertTabText: { color: isDark ? tc.text : colors.ink, fontWeight: '500', textAlign: 'center' },
  tabTextActive: { color: colors.white, fontWeight: '700' },
  card: { position: 'relative', overflow: 'hidden', flexDirection: 'row', borderRadius: 19, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: isDark ? tc.border : '#D2E7E4', backgroundColor: tc.surface, minHeight: 96, shadowColor: '#174B48', shadowOpacity: isDark ? 0 : 0.07, shadowOffset: { width: 0, height: 2 }, shadowRadius: 4, elevation: isDark ? 0 : 2 },
  cardTitle: { fontSize: 16, lineHeight: 21, fontWeight: '700' },
  badge: { borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5 },
  badgeText: { color: colors.white, fontSize: 12, fontWeight: '700', textTransform: 'capitalize' },
  cardMsg: { fontSize: 14, marginBottom: 5, lineHeight: 19 },
  guideButton: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, minHeight: 38, paddingHorizontal: 8, borderRadius: 9, backgroundColor: isDark ? tc.background : colors.primarySoft },
  guideLabel: { flexShrink: 1, color: isDark ? colors.eucalyptus : colors.primaryHover, fontSize: 13, fontWeight: '700' },
  date: { fontSize: 12, lineHeight: 16 },
  markBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 6, paddingVertical: 5 },
  markText: { fontSize: 12, fontWeight: '600' },
  empty: { alignItems: 'center', paddingVertical: 48 },
  emptyText: { fontSize: 15, color: tc.textSecondary, marginTop: 12 },
  error: { color: isDark ? colors.dangerTextDark : colors.dangerText, paddingHorizontal: spacing.md, paddingTop: 8 },
  list: { paddingHorizontal: 14, paddingTop: 12, paddingBottom: 24 },
  emptyList: { flexGrow: 1, justifyContent: 'center', paddingBottom: 62 },
  alertEmpty: { alignItems: 'center', paddingHorizontal: 14, paddingVertical: 14 },
  emptyIcon: { width: 98, height: 98, borderRadius: 49, alignItems: 'center', justifyContent: 'center', backgroundColor: isDark ? tc.surface : colors.headerStart },
  alertEmptyTitle: { color: isDark ? tc.text : colors.ink, fontSize: 21, fontWeight: '800', textAlign: 'center', marginTop: 10 },
  alertEmptyDescription: { maxWidth: 226, color: tc.textMuted, fontSize: 14, lineHeight: 19, textAlign: 'center', marginTop: 10 },
});
