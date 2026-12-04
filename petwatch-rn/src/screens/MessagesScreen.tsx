import OwnerTabHeader from '../components/OwnerTabHeader';
import { roundedScreenPanel } from '../components/HeaderSurface';
import Toast from 'react-native-toast-message';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, FlatList, StyleSheet, TextInput, Modal, ScrollView, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import ArchiveDialog from '../components/ArchiveDialog';
import BulkSelectionBar from '../components/BulkSelectionBar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { format, isToday, isYesterday, isValid } from 'date-fns';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useOwnerNotifications } from '../context/OwnerNotificationsContext';
import { ownerSharedRecordsApi, ownerCareApi, ownerInboxApi, OwnerConversation } from '../services/api';
import { colors } from '../theme/colors';

const GREEN = colors.primary;
const inboxGradient = [colors.primary, colors.primaryHover] as const;
type Tab = 'all' | 'unread' | 'updates';
type InboxAction = 'archive' | 'restore';
type InboxItem = { key: string; clinicName: string; message: string; date: string; records: any[]; read: boolean; threadId?: string; notificationId?: string; notificationType?: string; petName?: string; petId?: number };
const initials = (name: string) => {
  const words = name.split(/\s+/).filter(word => /[a-z0-9]/i.test(word) && !/^(and|veterinary|clinic|animal|hospital)$/i.test(word));
  const capitals = (words[0] || '').match(/[A-Z]/g);
  return capitals && capitals.length > 1 ? capitals.slice(0, 2).join('') : words.slice(0, 2).map(word => word[0]).join('').toUpperCase() || 'VC';
};
const timestamp = (value: string) => {
  const date = new Date(value);
  return !isValid(date) ? '' : isToday(date) ? format(date, 'h:mm a') : isYesterday(date) ? 'Yesterday' : format(date, 'MMM d');
};
const chip = (record: any): { label: string; icon: keyof typeof Ionicons.glyphMap } => {
  const type = `${record.type || ''} ${record.category || ''}`.toLowerCase();
  if (/lab|test|result/.test(type)) return { label: 'Lab Result', icon: 'document-text-outline' };
  if (/vacci|vaccine/.test(type)) return { label: 'Vaccination', icon: 'medkit-outline' };
  if (/appointment/.test(type)) return { label: 'Appointment', icon: 'calendar-outline' };
  if (/visit|consultation/.test(type)) return { label: 'Visit Summary', icon: 'document-text-outline' };
  return { label: 'Patient Record', icon: 'document-text-outline' };
};

export default function MessagesScreen({ navigation }: any) {
  const { token, user } = useAuth();
  const { colors: tc, isDark } = useTheme();
  const { notifications, refresh: refreshNotifications, markRead } = useOwnerNotifications();
  const [bundles, setBundles] = useState<any[]>([]);
  const [threads, setThreads] = useState<OwnerConversation[]>([]);
  const [readIds, setReadIds] = useState<string[]>([]);
  const readIdsRef = useRef<string[]>([]);
  const readReady = useRef(false);
  const storageWrites = useRef(Promise.resolve());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [archivedIds, setArchivedIds] = useState<string[]>([]);
  const [removed, setRemoved] = useState<Record<string, number>>({});
  const [showArchived, setShowArchived] = useState(false);
  const [selection, setSelection] = useState<string[] | null>(null);
  const [pendingAction, setPendingAction] = useState<{ type: InboxAction; items: InboxItem[] } | null>(null);
  const [archiving, setArchiving] = useState(false);
  const archiveBusy = useRef(false);
  const [archiveError, setArchiveError] = useState('');
  const archiveRevision = useRef(0);
  const [tab, setTab] = useState<Tab>('all');
  const [searching, setSearching] = useState(false);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<InboxItem | null>(null);
  const [selectedRecord, setSelectedRecord] = useState<any>(null);
  const [composing, setComposing] = useState(false);
  const [clinics, setClinics] = useState<any[]>([]);
  const [loadingClinics, setLoadingClinics] = useState(false);
  const [composeError, setComposeError] = useState('');
  const revision = useRef(0);
  const openingConversation = useRef(false);
  const currentToken = useRef(token);
  currentToken.current = token;
  const storageKey = `inbox-read:${user?.id || user?.email || ''}`;
  const s = styles(tc, isDark);

  useEffect(() => { setBundles([]); setThreads([]); setArchivedIds([]); setRemoved({}); setSelection(null); setPendingAction(null); setArchiveError(''); setShowArchived(false); setReadIds([]); readIdsRef.current = []; readReady.current = false; setSelected(null); setComposing(false); }, [token]);
  const load = useCallback(async (showLoading = false) => {
    if (!token) return;
    const request = ++revision.current;
    const archiveRequest = archiveRevision.current;
    if (showLoading) setLoading(true);
    try {
      const [rows, conversations, saved, preferences] = await Promise.all([ownerSharedRecordsApi.list(token), ownerInboxApi.list(token), readReady.current ? Promise.resolve(null) : AsyncStorage.getItem(storageKey), ownerInboxApi.inboxPreferences(token)]);
      if (request !== revision.current || currentToken.current !== token) return;
      if (!readReady.current) {
        let ids: string[] = [];
        try { const parsed = saved ? JSON.parse(saved) : []; if (Array.isArray(parsed)) ids = parsed.filter(id => typeof id === 'string'); } catch { /* A corrupt preference must not hide clinic messages. */ }
        readIdsRef.current = ids; setReadIds(ids); readReady.current = true;
      }
      setBundles(rows);
      setThreads(conversations);
      if (archiveRequest === archiveRevision.current) {
        setArchivedIds(Array.isArray(preferences) ? preferences : preferences.archived);
        setRemoved(preferences.removed || {});
      }
      setError('');
    } catch (failure: any) { if (request === revision.current) setError(failure.message || 'Unable to load clinic messages.'); }
    finally { if (request === revision.current) setLoading(false); }
  }, [token, storageKey]);
  useFocusEffect(useCallback(() => {
    void load(true);
    const timer = setInterval(() => void load(), 5000);
    return () => { clearInterval(timer); revision.current++; };
  }, [load]));

  const shares: InboxItem[] = bundles.map(bundle => ({
    key: `share:${bundle.petId}:${bundle.id}`, clinicName: bundle.clinicName || 'Veterinary clinic',
    message: bundle.message?.trim() || `Records shared for ${bundle.petName || 'your pet'}.`, date: bundle.createdAt,
    records: Array.isArray(bundle.records) ? bundle.records : [], petName: bundle.petName, petId: Number(bundle.petId),
    read: readIds.includes(`share:${bundle.petId}:${bundle.id}`),
  }));
  const updates: InboxItem[] = notifications.filter(item => !/outbreak|disease|epidemic/i.test(item.type)).map(item => ({
    key: `notification:${item.id}`, notificationId: item.id, notificationType: item.type, clinicName: item.clinicName || item.title,
    message: item.message, date: item.date, records: [], read: item.read,
  }));
  const conversations: InboxItem[] = threads.map(thread => ({ key: `thread:${thread.id}`, threadId: thread.id, clinicName: thread.clinicName,
    message: thread.preview || `Start a conversation about ${thread.petName}.`, date: thread.time, petName: thread.petName, records: [], read: !thread.unread }));
  const allItems = [...conversations, ...shares, ...updates].sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));
  const items = allItems.filter(item =>
    (removed[item.key] === undefined || (Date.parse(item.date) || 0) > removed[item.key])
    && archivedIds.includes(item.key) === showArchived);
  const unread = items.filter(item => !item.read).length;
  const query = search.trim().toLowerCase();
  const shown = items.filter(item => (tab !== 'unread' || !item.read) && (tab !== 'updates' || !!item.notificationId) &&
    (!query || `${item.clinicName} ${item.message} ${item.petName || ''} ${item.records.map(record => record.title || '').join(' ')}`.toLowerCase().includes(query)));
  const selectedItems = shown.filter(item => selection?.includes(item.key));
  const toggleItem = (key: string) => setSelection(current => current?.includes(key) ? current.filter(item => item !== key) : [...(current || []), key]);
  const archiveAction = showArchived ? 'restore' : 'archive';
  const prepareAction = (type: InboxAction) => {
    setArchiveError('');
    setPendingAction({ type, items: selectedItems });
  };
  const actionLabel = pendingAction?.type === 'restore' ? 'Restore' : 'Archive';

  const confirmArchive = async () => {
    if (!token || !pendingAction?.items.length || archiveBusy.current) return;
    const { type: action, items: targetsToUpdate } = pendingAction;
    const keys = targetsToUpdate.map(item => item.key);
    const targets = new Set(keys);
    archiveBusy.current = true; setArchiving(true); setArchiveError('');
    archiveRevision.current++;
    try {
      await ownerInboxApi.updateMany(token, keys, action);
      if (currentToken.current !== token) return;
      archiveRevision.current++;
      setArchivedIds(ids => action === 'archive' ? [...new Set([...ids, ...keys])] : ids.filter(key => !targets.has(key)));
      setSelection(null);
      setPendingAction(null);
      const verb = action === 'archive' ? 'archived' : 'restored';
      Toast.show({ type: 'conversationSuccess', text1: `${keys.length} conversation${keys.length === 1 ? '' : 's'} ${verb}` });
    } catch (failure: any) {
      if (currentToken.current === token) setArchiveError(failure.message || 'Unable to update this conversation.');
    } finally { archiveBusy.current = false; setArchiving(false); }
  };

  const markItemRead = async (item: InboxItem) => {
    if (item.read) return;
    try {
      if (item.notificationId) await markRead(item.notificationId);
      else {
        const next = [...new Set([...readIdsRef.current, item.key])];
        readIdsRef.current = next; setReadIds(next);
        const write = storageWrites.current.catch(() => {}).then(() => AsyncStorage.setItem(storageKey, JSON.stringify(next)));
        storageWrites.current = write;
        await write;
      }
    } catch (failure: any) { setError(failure.message || 'Unable to save read status.'); }
  };
  const openItem = async (item: InboxItem, record?: any) => {
    if (item.threadId) {
      navigation.navigate('ClinicConversation', { threadId: item.threadId, thread: threads.find(thread => thread.id === item.threadId) });
      return;
    }
    if (!record && item.petId && token) {
      if (openingConversation.current) return;
      openingConversation.current = true;
      try {
        const thread = threads.find(thread => thread.petId === item.petId) || await ownerInboxApi.create(token, item.petId);
        if (currentToken.current !== token) return;
        setThreads(items => [thread, ...items.filter(item => item.id !== thread.id)]);
        await markItemRead(item);
        navigation.navigate('ClinicConversation', { threadId: thread.id, thread });
      } catch (failure: any) { setError(failure.message || 'Unable to open this conversation.'); }
      finally { openingConversation.current = false; }
      return;
    }
    setSelected(item); setSelectedRecord(record || null);
    await markItemRead(item);
  };
  const openCompose = async () => {
    setComposing(true); setLoadingClinics(true); setComposeError('');
    try { if (!token) return; const care = await ownerCareApi.overview(token); if (currentToken.current === token) setClinics(care.clinicPets); }
    catch (failure: any) { setComposeError(failure.message || 'Unable to load clinic contacts.'); }
    finally { setLoadingClinics(false); }
  };
  const contact = async (patient: any) => {
    if (!token || loadingClinics) return;
    setLoadingClinics(true); setComposeError('');
    try {
      const thread = await ownerInboxApi.create(token, Number(patient.id));
      if (currentToken.current !== token) return;
      setThreads(items => [thread, ...items.filter(item => item.id !== thread.id)]); setComposing(false);
      navigation.navigate('ClinicConversation', { threadId: thread.id, thread });
    } catch (failure: any) { setComposeError(failure.message || 'Unable to open this conversation.'); }
    finally { setLoadingClinics(false); }
  };

  const accent = isDark ? colors.eucalyptus : GREEN;
  const refreshInbox = () => { void load(true); void refreshNotifications(); };
  const toggleSearch = () => { setSearching(value => !value); setSearch(''); setSelection(null); };

  return <SafeAreaView style={s.safe} edges={['left', 'right', 'bottom']}>
    <OwnerTabHeader title="Inbox" panelOverlap={roundedScreenPanel.borderTopLeftRadius}
      onBack={() => navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Main', { screen: 'Home' })}
      search={{ expanded: searching, onPress: toggleSearch }} />
    <View style={s.panel}>
      <View style={s.tabs} accessibilityRole="tablist">
        {([{ id: 'all', label: `All (${items.length})` }, { id: 'unread', label: `Unread (${unread})` }, { id: 'updates', label: 'Clinic Updates' }] as const).map(option => (
          <TouchableOpacity key={option.id} accessibilityRole="tab" accessibilityState={{ selected: tab === option.id }}
            onPress={() => { setTab(option.id); setSelection(null); }} style={[s.tab, tab === option.id && s.activeTab]}>
            <Text style={[s.tabText, tab === option.id && s.activeTabText]}>{option.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {searching && (
        <View style={s.searchBox}>
          <Ionicons name="search-outline" size={20} color={tc.textSecondary} />
          <TextInput accessibilityLabel="Search inbox messages" autoFocus placeholder="Search clinic, pet, or message" placeholderTextColor={tc.textMuted}
            value={search} onChangeText={value => { setSearch(value); setSelection(null); }} style={s.searchInput} />
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close inbox search" onPress={toggleSearch}>
            <Ionicons name="close" size={21} color={tc.textSecondary} />
          </TouchableOpacity>
        </View>
      )}
      {!!error && <TouchableOpacity onPress={refreshInbox} style={s.errorBox}><Text style={s.error}>{error} Tap to retry.</Text></TouchableOpacity>}
      <TouchableOpacity accessibilityRole="button" style={s.archiveRow} onPress={() => { setShowArchived(!showArchived); setTab('all'); setSelection(null); }}>
        <Ionicons name={showArchived ? 'arrow-back-outline' : 'archive-outline'} size={21} color={accent} />
        <Text style={s.archiveLabel}>{showArchived ? 'Back to inbox' : 'Archived conversations'}</Text>
        <Ionicons name="chevron-forward" size={17} color={accent} />
      </TouchableOpacity>
      {selection !== null && <View style={s.selectionWrap}>
        <BulkSelectionBar selected={selectedItems.length} total={shown.length}
          actionLabel={showArchived ? 'Restore selected' : 'Archive selected'}
          onSelectAll={() => setSelection(selectedItems.length === shown.length ? [] : shown.map(item => item.key))}
          onCancel={() => setSelection(null)} onAction={() => prepareAction(archiveAction)} />
      </View>}
      <FlatList
        data={shown}
        keyExtractor={item => item.key}
        refreshing={loading}
        onRefresh={refreshInbox}
        contentContainerStyle={s.list}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => {
          const checked = selection?.includes(item.key) ?? false;
          const notificationTag = /appointment|vacci|vaccine|lab|test|result/i.test(item.notificationType || '')
            ? chip({ type: item.notificationType }).label : '';
          return (
            <TouchableOpacity accessibilityRole={selection === null ? 'button' : 'checkbox'}
              accessibilityLabel={selection === null ? `Open ${item.read ? '' : 'unread '}message from ${item.clinicName}` : item.clinicName}
              accessibilityState={selection === null ? undefined : { checked }}
              style={[s.card, (!item.read || checked) && s.unreadCard]}
              onPress={() => selection === null ? void openItem(item) : toggleItem(item.key)}
              onLongPress={selection === null ? () => setSelection([item.key]) : undefined} delayLongPress={250}
              accessibilityHint={selection === null ? (showArchived ? 'Long press to restore conversations.' : 'Long press to archive conversations.') : undefined}>
              {selection !== null && <Ionicons name={checked ? 'checkbox' : 'square-outline'} size={21} color={accent} style={s.checkbox} />}
              <LinearGradient colors={inboxGradient} style={s.avatar}><Text style={s.initials}>{initials(item.clinicName)}</Text></LinearGradient>
              <View style={s.cardContent}>
                <View style={s.cardHeading}>
                  {!item.read && <View style={s.unreadDot} />}
                  <Text style={s.clinicName} numberOfLines={1}>{item.clinicName}</Text>
                  <Text style={s.time}>{timestamp(item.date)}</Text>
                </View>
                <Text style={s.message} numberOfLines={2}>{item.message}</Text>
                {item.records.length > 0 ? (
                  <View style={s.chips}>
                    {item.records.map((record, index) => {
                      const tag = chip(record);
                      if (selection !== null) return <View key={`${record.id || index}:${index}`} style={s.chip}><Text style={s.chipText}>{tag.label}</Text></View>;
                      return <TouchableOpacity key={`${record.id || index}:${index}`} accessibilityRole="button"
                        accessibilityLabel={`Open ${tag.label}: ${record.title || ''}`} style={s.chip} onPress={() => void openItem(item, record)}>
                        <Text style={s.chipText}>{tag.label}</Text>
                      </TouchableOpacity>;
                    })}
                  </View>
                ) : !!notificationTag && <View style={s.chips}><View style={s.chip}><Text style={s.chipText}>{notificationTag}</Text></View></View>}
              </View>
            </TouchableOpacity>
          );
        }}
        ListEmptyComponent={
          <View style={s.empty}>
            {loading ? <ActivityIndicator color={accent} /> : <Ionicons name="mail-outline" size={40} color={tc.textMuted} />}
            <Text style={s.emptyTitle}>{loading ? 'Loading your inbox?' : query ? 'No matching messages' : tab === 'unread' ? 'You?re all caught up' : tab === 'updates' ? 'No clinic updates yet' : showArchived ? 'No archived conversations' : 'No messages yet'}</Text>
            {!loading && <Text style={s.emptyText}>{query ? 'Try another clinic, pet, or search term.' : 'Messages and shared records from your clinic will appear here.'}</Text>}
          </View>
        }
      />
      {selection === null && <TouchableOpacity accessibilityRole="button" accessibilityLabel="Compose message to a clinic" style={s.compose} onPress={() => void openCompose()}>
        <LinearGradient colors={inboxGradient} style={s.composeGradient}><Ionicons name="create-outline" size={30} color={colors.white} /></LinearGradient>
      </TouchableOpacity>}
    </View>

    <ArchiveDialog visible={!!pendingAction}
      title={`${actionLabel} selected?`}
      subject={pendingAction?.items.length === 1 ? pendingAction.items[0].clinicName : `${pendingAction?.items.length ?? 0} conversations`}
      description={pendingAction?.type === 'restore' ? 'Move the selected items back to your inbox.' : 'Move the selected items to Archived conversations. You can restore them anytime.'}
      confirmLabel={actionLabel}
      busy={archiving} error={archiveError} onConfirm={() => void confirmArchive()} onCancel={() => setPendingAction(null)} />

    <Modal visible={!!selected} transparent animationType="slide" onRequestClose={() => { setSelected(null); setSelectedRecord(null); }}>
      <View style={s.backdrop}><View style={s.sheet}><View style={s.sheetHeader}><Text style={s.sheetTitle}>{selectedRecord ? chip(selectedRecord).label : selected?.clinicName}</Text><TouchableOpacity accessibilityLabel="Close message details" onPress={() => { setSelected(null); setSelectedRecord(null); }}><Ionicons name="close" size={25} color={tc.text} /></TouchableOpacity></View>
        <ScrollView contentContainerStyle={s.detailContent}>
          <Text style={s.detailClinic}>{selected?.clinicName}</Text><Text style={s.detailMeta}>{[selected?.petName, selected ? timestamp(selected.date) : ''].filter(Boolean).join(' · ')}</Text>
          {selectedRecord ? <><Text style={s.recordTitle}>{selectedRecord.title || chip(selectedRecord).label}</Text><Text style={s.detailBody}>{selectedRecord.detail || 'No additional details recorded.'}</Text>{!!selectedRecord.date && <Text style={s.detailMeta}>{timestamp(selectedRecord.date)}</Text>}</> : <><Text style={s.detailBody}>{selected?.message}</Text>{selected?.records.map((record, index) => <TouchableOpacity key={`${record.id || index}:${index}`} style={s.recordRow} onPress={() => setSelectedRecord(record)}><Ionicons name={chip(record).icon} size={21} color={GREEN} /><View style={{ flex: 1 }}><Text style={s.recordTitle}>{record.title || chip(record).label}</Text><Text style={s.detailMeta}>{chip(record).label}</Text></View><Ionicons name="chevron-forward" size={20} color={tc.textSecondary} /></TouchableOpacity>)}</>}
          {!!selected?.notificationId && <TouchableOpacity style={s.primaryButton} onPress={() => { setSelected(null); navigation.navigate('Notifications'); }}><Text style={s.primaryText}>Open notification</Text></TouchableOpacity>}
        </ScrollView>
      </View></View>
    </Modal>
    <Modal visible={composing} transparent animationType="slide" onRequestClose={() => setComposing(false)}><View style={s.backdrop}><View style={s.sheet}><View style={s.sheetHeader}><Text style={s.sheetTitle}>New message</Text><TouchableOpacity accessibilityLabel="Close clinic contacts" onPress={() => setComposing(false)}><Ionicons name="close" size={25} color={tc.text} /></TouchableOpacity></View><Text style={s.contactDescription}>Choose a linked patient to message their clinic.</Text>{!!composeError && <Text style={[s.error, s.contactDescription]}>{composeError}</Text>}<FlatList data={clinics} keyExtractor={clinic => String(clinic.id)} contentContainerStyle={s.detailContent} renderItem={({ item }) => <TouchableOpacity disabled={loadingClinics} style={s.recordRow} onPress={() => void contact(item)}><Ionicons name="chatbubble-outline" size={22} color={GREEN} /><View style={{ flex: 1 }}><Text style={s.recordTitle}>{item.name}</Text><Text style={s.detailMeta}>{item.clinic_name}</Text></View><Ionicons name="chevron-forward" size={20} color={tc.textSecondary} /></TouchableOpacity>} ListEmptyComponent={<View style={s.empty}>{loadingClinics && <ActivityIndicator color={GREEN} />}<Text style={s.emptyText}>{loadingClinics ? 'Loading linked patients...' : 'No linked clinic patients yet. Register your pet with a clinic to start messaging.'}</Text></View>} /></View></View></Modal>
  </SafeAreaView>;
}

const styles = (tc: typeof colors.light, dark: boolean) => {
  const accent = dark ? colors.eucalyptus : colors.primaryHover;
  const shadow = { shadowColor: colors.ink, shadowOpacity: 0.15, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, elevation: 2 };
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: tc.background },
    panel: { ...roundedScreenPanel, backgroundColor: tc.background, marginTop: -roundedScreenPanel.borderTopLeftRadius },
    tabs: { flexDirection: 'row', gap: 5, marginHorizontal: 14, marginTop: 13, marginBottom: 6, padding: 6, borderRadius: 15, backgroundColor: dark ? tc.surface : colors.headerStart },
    tab: { flex: 1, minHeight: 36, paddingHorizontal: 3, paddingVertical: 5, justifyContent: 'center', alignItems: 'center', borderRadius: 11, backgroundColor: dark ? tc.background : colors.hoverBand },
    activeTab: { backgroundColor: tc.surface, ...shadow },
    tabText: { color: tc.text, textAlign: 'center', fontSize: 13, fontWeight: '500' },
    activeTabText: { color: accent, fontWeight: '700' },
    archiveRow: { marginHorizontal: 14, minHeight: 46, paddingHorizontal: 4, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: 1, borderColor: tc.border },
    selectionWrap: { marginHorizontal: 14 },
    checkbox: { marginTop: 12 },
    archiveLabel: { flex: 1, color: accent, fontSize: 14, fontWeight: '600' },
    list: { paddingHorizontal: 14, paddingBottom: 91 },
    card: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 13, paddingHorizontal: 4, minHeight: 70, borderBottomWidth: 1, borderColor: tc.border },
    unreadCard: { backgroundColor: dark ? tc.surface : colors.hoverRow },
    avatar: { width: 44, height: 44, borderRadius: 22, justifyContent: 'center', alignItems: 'center', marginTop: 3 },
    initials: { color: colors.white, fontSize: 17, fontWeight: '700' },
    cardContent: { flex: 1, minWidth: 0 },
    cardHeading: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    unreadDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: accent },
    clinicName: { flex: 1, color: tc.text, fontSize: 15, lineHeight: 20, fontWeight: '800' },
    time: { color: tc.textMuted, fontSize: 12, lineHeight: 17 },
    message: { color: tc.textSecondary, fontSize: 13, lineHeight: 17, marginTop: 2, marginRight: 34 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 5 },
    chip: { borderRadius: 11, backgroundColor: dark ? tc.surface : colors.primarySoft, paddingHorizontal: 9, paddingVertical: 3 },
    chipText: { color: accent, fontSize: 11, fontWeight: '600' },
    searchBox: { marginHorizontal: 14, marginVertical: 5, borderWidth: 1, borderColor: tc.border, borderRadius: 12, flexDirection: 'row', gap: 9, alignItems: 'center', paddingHorizontal: 10, backgroundColor: tc.surface },
    searchInput: { flex: 1, paddingVertical: 10, fontSize: 14, color: tc.text },
    errorBox: { paddingHorizontal: 16, paddingVertical: 7 },
    error: { color: dark ? colors.dangerTextDark : colors.dangerText, fontSize: 13 },
    empty: { alignItems: 'center', padding: 30, gap: 12 },
    emptyTitle: { color: tc.text, fontSize: 16, fontWeight: '700', textAlign: 'center' },
    emptyText: { color: tc.textSecondary, fontSize: 13, lineHeight: 20, textAlign: 'center' },
    compose: { position: 'absolute', right: 17, bottom: 17, borderRadius: 19, ...shadow, elevation: 5 },
    composeGradient: { width: 58, height: 58, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
    backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.overlay }, sheet: { maxHeight: '85%', backgroundColor: tc.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 22, paddingBottom: 28 }, sheetHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 22, paddingBottom: 15 }, sheetTitle: { color: tc.text, fontSize: 20, fontWeight: '700', flex: 1 }, detailContent: { paddingHorizontal: 22, paddingBottom: 18 }, detailClinic: { color: tc.text, fontSize: 17, fontWeight: '700' }, detailMeta: { color: tc.textSecondary, fontSize: 12, lineHeight: 18 }, detailBody: { color: tc.text, fontSize: 14, lineHeight: 22, marginVertical: 16 }, recordTitle: { color: tc.text, fontSize: 15, fontWeight: '600', marginTop: 4 }, recordRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 15, borderBottomWidth: 1, borderBottomColor: tc.border }, primaryButton: { backgroundColor: GREEN, borderRadius: 10, alignItems: 'center', padding: 13, marginTop: 15 }, primaryText: { color: colors.white, fontWeight: '700' }, contactDescription: { marginHorizontal: 22, marginBottom: 10, color: tc.textSecondary, fontSize: 13, lineHeight: 20 },
  });
};
