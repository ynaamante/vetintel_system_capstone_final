import React, { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import AppHeader from '../components/AppHeader';
import { roundedScreenPanel } from '../components/HeaderSurface';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { ownerCareApi } from '../services/api';
import { colors } from '../theme/colors';
import type { OwnerMedicalRecord } from '../utils/medicalActivity';
import { dateLabel } from '../utils/ownerCare';

type Props = {
  route: { params?: { petId: string; recordKey: string; petName?: string; record?: OwnerMedicalRecord } };
};

export default function HealthRecordDetailsScreen({ route }: Props) {
  const { token } = useAuth();
  const { colors: theme, isDark } = useTheme();
  const { petId, recordKey } = route.params ?? {};
  const [details, setDetails] = useState<{ petName: string; record: OwnerMedicalRecord }>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const headingColor = isDark ? theme.text : colors.ink;

  useFocusEffect(useCallback(() => {
    setDetails(undefined);
    setError('');
    if (route.params?.record) {
      setDetails({ petName: route.params.petName || '', record: route.params.record });
      return;
    }
    if (!token || !petId || !recordKey) {
      setError('Open a record from your pet’s Health Report.');
      return;
    }

    let active = true;
    void ownerCareApi.medicalActivity(petId, token).then(activity => {
      if (!active) return;
      const record = activity.records.find(item => item.key === recordKey);
      if (record) setDetails({ petName: activity.petName, record });
      else setError('This record is no longer available in your pet’s Health Report.');
    }).catch(() => {
      if (active) setError('Unable to load this medical record.');
    });
    return () => { active = false; };
  }, [token, petId, recordKey, route.params?.record, route.params?.petName, attempt]));

  const record = details?.record;
  const card = [styles.sectionCard, { backgroundColor: theme.surface, borderColor: theme.border }];
  const detailSubtitle = record?.category ? `${record.category} Details` : 'Record Details';
  const isMedication = /medication|prescription/i.test(record?.category || '');
  const sections = [...(record?.sections || [])].sort((left, right) => {
    if (!isMedication) return 0;
    const order = (title: string) => /dosing and schedule/i.test(title) ? 0
      : /instructions/i.test(title) ? 1
        : /^prescription$/i.test(title) ? 2 : 3;
    return order(left.title) - order(right.title);
  });
  const sectionTitle = (title: string) => {
    if (!isMedication) return title;
    if (/^dosing and schedule$/i.test(title)) return 'Medication Information';
    if (/^prescription$/i.test(title)) return 'Purpose / Diagnosis';
    return title;
  };
  const sectionBar = { backgroundColor: isDark ? colors.primarySoftDark : colors.paleSage };
  const sectionHeadingColor = isDark ? theme.text : colors.deepForest;
  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]}>
      <AppHeader title="Medical Record" subtitle={detailSubtitle} tone="mint" showActions={false} />
      <ScrollView style={[roundedScreenPanel, { backgroundColor: theme.surface }]} contentContainerStyle={styles.content}>
        {error ? (
          <View style={styles.message}>
            <Text accessibilityRole="alert" style={{ color: theme.text }}>{error}</Text>
            {!!petId && !!recordKey && !!token && (
              <TouchableOpacity accessibilityRole="button" onPress={() => setAttempt(value => value + 1)} style={styles.retry}>
                <Text style={styles.retryText}>Try again</Text>
              </TouchableOpacity>
            )}
          </View>
        ) : !record ? (
          <View style={styles.message}>
            <ActivityIndicator color={colors.primary} />
            <Text accessibilityLiveRegion="polite" style={{ color: theme.textMuted }}>Loading medical record…</Text>
          </View>
        ) : (
          <>
            <View style={styles.summary}>
              <Text accessibilityRole="header" style={[styles.title, { color: headingColor }]}>{record.title}</Text>
              <View style={styles.summaryMeta}>
                {!!record.status && (
                  <View style={[styles.badge, { backgroundColor: colors.successBg }]}>
                    <View style={[styles.badgeDot, { backgroundColor: colors.success }]} />
                    <Text style={[styles.badgeText, { color: colors.successText }]}>{record.status}</Text>
                  </View>
                )}
                <View style={[styles.metaDivider, { backgroundColor: theme.border }]} />
                <Text style={[styles.category, { color: theme.textMuted }]}>{record.category}</Text>
              </View>
              <Text style={[styles.summaryLine, { color: theme.textMuted }]}>
                {[record.clinicName, (record.sharedAt || record.date) && `${record.origin === 'shared' || record.dateIsShared ? 'Shared ' : ''}${dateLabel(record.sharedAt || record.date || '')}`].filter(Boolean).join(' · ')}
              </Text>
            </View>
            <View style={card}>
              <View style={[styles.sectionHeading, sectionBar]}>
                <Text accessibilityRole="header" style={[styles.sectionTitle, { color: sectionHeadingColor }]}>Record Information</Text>
              </View>
              <View style={styles.recordInfoRow}>
                <View style={styles.recordInfoColumn}>
                  <Text style={[styles.label, { color: theme.textMuted }]}>Clinic</Text>
                  <Text selectable style={[styles.infoValue, { color: theme.text }]}>{record.clinicName || 'Not provided'}</Text>
                </View>
                <View style={[styles.recordInfoDivider, { backgroundColor: theme.border }]} />
                <View style={styles.recordInfoColumn}>
                  <Text style={[styles.label, { color: theme.textMuted }]}>{record.origin === 'shared' || record.dateIsShared ? 'Date Shared' : 'Date Recorded'}</Text>
                  <Text selectable style={[styles.infoValue, { color: theme.text }]}>{dateLabel(record.sharedAt || record.date || '') || 'Not provided'}</Text>
                </View>
              </View>
            </View>
            {sections.length ? sections.map(group => (
              <View key={group.title} style={card}>
                <View style={[styles.sectionHeading, sectionBar]}>
                  <Text accessibilityRole="header" style={[styles.sectionTitle, { color: sectionHeadingColor }]}>{sectionTitle(group.title)}</Text>
                </View>
                <View style={styles.sectionBody}>
                  {group.fields.map((field, index) => {
                    if (isMedication && /instructions/i.test(group.title) && /owner instructions/i.test(field.label)) {
                      const instructions = (field.value.match(/[^.!?\n]+[.!?]?/g) || [field.value]).map(item => item.trim()).filter(Boolean);
                      return (
                        <View key={`${field.label}-${index}`} style={styles.instructionList}>
                          {instructions.map((instruction, instructionIndex) => (
                            <View key={`${instructionIndex}-${instruction}`} style={styles.instructionItem}>
                              <View style={[styles.instructionDot, { backgroundColor: colors.success }]} />
                              <Text selectable style={[styles.value, { color: theme.text }]}>{instruction}</Text>
                            </View>
                          ))}
                        </View>
                      );
                    }
                    return (
                      <View key={`${field.label}-${index}`} style={[styles.field, { borderTopColor: theme.border }]}>
                        <Text style={[styles.label, { color: theme.textMuted }]}>{field.label}</Text>
                        <Text selectable style={[styles.value, { color: theme.text }]}>{field.value}</Text>
                      </View>
                    );
                  })}
                </View>
              </View>
            )) : (
              <View style={card}>
                <View style={[styles.sectionHeading, sectionBar]}>
                  <Text accessibilityRole="header" style={[styles.sectionTitle, { color: sectionHeadingColor }]}>
                    {record.origin === 'shared' ? 'Doctor update' : 'Record details'}
                  </Text>
                </View>
                <View style={styles.sectionBody}>
                  <Text selectable style={[styles.value, { color: theme.text }]}>{record.detail || 'No additional details recorded.'}</Text>
                  {!!record.verifiedBy && <Text style={[styles.label, { color: theme.textMuted }]}>{`Verified by ${record.verifiedBy}`}</Text>}
                </View>
              </View>
            )}
            {record.origin === 'shared' && !!record.sharedBy && (
              <Text style={[styles.source, { color: theme.textMuted }]}>Shared by {record.sharedBy}</Text>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { padding: 16, paddingBottom: 28, gap: 14 },
  summary: { paddingHorizontal: 2, paddingTop: 4, paddingBottom: 4, gap: 8 },
  title: { fontSize: 25, lineHeight: 31, fontWeight: '700' },
  summaryMeta: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  category: { fontSize: 15, lineHeight: 20 },
  summaryLine: { fontSize: 14, lineHeight: 20 },
  sectionCard: { borderWidth: 1, borderRadius: 16, overflow: 'hidden' },
  sectionHeading: { paddingHorizontal: 16, paddingVertical: 9 },
  sectionTitle: { fontSize: 17, lineHeight: 23, fontWeight: '700' },
  sectionBody: { paddingHorizontal: 16, paddingBottom: 6 },
  recordInfoRow: { minHeight: 72, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10 },
  recordInfoColumn: { flex: 1, justifyContent: 'center', gap: 2 },
  recordInfoDivider: { width: StyleSheet.hairlineWidth, height: 46, marginHorizontal: 16 },
  infoValue: { fontSize: 15, lineHeight: 21, fontWeight: '700' },
  instructionList: { gap: 7, paddingVertical: 10 },
  instructionItem: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  instructionDot: { width: 7, height: 7, borderRadius: 4, marginTop: 7 },
  label: { width: '40%', fontSize: 14, lineHeight: 20 },
  value: { flex: 1, fontSize: 14, lineHeight: 21, fontWeight: '500' },
  field: { minHeight: 40, flexDirection: 'row', alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 8, gap: 10 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 12 },
  badgeDot: { width: 7, height: 7, borderRadius: 4 },
  badgeText: { fontSize: 13, lineHeight: 18, fontWeight: '700', textTransform: 'capitalize' },
  metaDivider: { width: 1, height: 18 },
  source: { fontSize: 13, lineHeight: 18, paddingHorizontal: 4 },
  message: { alignItems: 'center', padding: 24, gap: 12 },
  retry: { backgroundColor: colors.primary, borderRadius: 10, paddingHorizontal: 16, justifyContent: 'center', minHeight: 44 },
  retryText: { color: colors.white, fontWeight: '600' },
});
