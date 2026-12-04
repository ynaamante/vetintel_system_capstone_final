import OwnerTabHeader from '../components/OwnerTabHeader';
import { roundedScreenPanel } from '../components/HeaderSurface';
import React, { useCallback, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, FlatList, Image, ActivityIndicator, TextInput, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useFonts } from 'expo-font';
import Toast from 'react-native-toast-message';
import { colors } from '../theme/colors';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { ownerCareApi } from '../services/api';

const panelOverlap = roundedScreenPanel.borderTopLeftRadius;
const fonts = { VetIntelArchiveBold: require('../assets/fonts/Lato-Bold.ttf') };
const archiveDate = (value?: string) => {
  if (!value) return 'Archive date unavailable';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Archive date unavailable' : 'Archived ' + date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

export default function ArchivedPetsScreen({ navigation }: any) {
  const { token } = useAuth();
  const { colors: tc, isDark } = useTheme();
  const [fontLoaded] = useFonts(fonts);
  const bold = { fontFamily: fontLoaded ? 'VetIntelArchiveBold' : undefined, fontWeight: fontLoaded ? 'normal' as const : '700' as const };
  const [pets, setPets] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [restoring, setRestoring] = useState<string | null>(null);
  const restoreBusy = useRef(false);
  const currentToken = useRef(token);
  currentToken.current = token;
  const revision = useRef(0);
  const s = styles(tc, isDark);
  const accent = isDark ? colors.eucalyptus : colors.primary;
  const load = useCallback(async (active: () => boolean = () => true) => {
    if (!token) return;
    const request = ++revision.current;
    try {
      const rows = await ownerCareApi.archivedPets(token);
      if (active() && currentToken.current === token && revision.current === request) { setPets(rows); setError(''); }
    } catch (failure: any) {
      if (active() && currentToken.current === token && revision.current === request) setError(failure.message || 'Unable to load archived pets.');
    } finally {
      if (active() && currentToken.current === token && revision.current === request) setLoading(false);
    }
  }, [token]);
  useFocusEffect(useCallback(() => {
    let active = true;
    setPets([]); setLoading(true); setError('');
    void load(() => active);
    return () => { active = false; revision.current++; };
  }, [load]));
  const restore = async (pet: any) => {
    if (!token || restoreBusy.current) return;
    restoreBusy.current = true;
    const key = pet.source + '-' + pet.id;
    setRestoring(key); revision.current++;
    try {
      await ownerCareApi.archivePet(String(pet.id), pet.source, false, token);
      if (currentToken.current !== token) return;
      revision.current++;
      setPets(rows => rows.filter(row => row.source + '-' + row.id !== key));
      setLoading(false);
      Toast.show({ type: 'conversationSuccess', text1: pet.name + ' restored', text2: 'Your pet is back in My pets.' });
    } catch (failure: any) {
      if (currentToken.current === token) Toast.show({ type: 'error', text1: failure.message || 'Unable to restore this pet.' });
    } finally { restoreBusy.current = false; setRestoring(null); }
  };
  const query = search.trim().toLowerCase();
  const shown = pets.filter(pet => [pet.name, pet.species, pet.breed, pet.clinic_name].filter(Boolean).join(' ').toLowerCase().includes(query));
  const refresh = () => { setLoading(true); void load(); };
  return (
    <SafeAreaView style={s.safe} edges={['left', 'right', 'bottom']}>
      <OwnerTabHeader title="Archived Pets" titleStyle={bold} onBack={() => navigation.goBack()} panelOverlap={panelOverlap} />
      <View style={s.panel}>
        <View style={s.controls}>
          <Text style={s.intro}>Restore archived pets to My Pets. Their medical records and appointments are preserved.</Text>
          <View style={s.search}>
            <Ionicons name="search-outline" size={22} color={tc.textSecondary} />
            <TextInput accessibilityLabel="Search archived pets" placeholder="Search archived pets" placeholderTextColor={tc.textMuted}
              value={search} onChangeText={setSearch} style={s.input} />
            {!!search && (
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => setSearch('')}>
                <Ionicons name="close-circle-outline" size={20} color={tc.textMuted} />
              </TouchableOpacity>
            )}
          </View>
          <Text accessibilityRole="header" style={[s.heading, bold]}>{pets.length} archived {pets.length === 1 ? 'pet' : 'pets'}</Text>
          {!!error && <TouchableOpacity accessibilityRole="button" onPress={refresh}><Text style={s.error}>{error} Tap to retry.</Text></TouchableOpacity>}
        </View>
        <FlatList
          data={shown}
          keyExtractor={pet => pet.source + '-' + pet.id}
          refreshing={loading}
          onRefresh={refresh}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={s.list}
          renderItem={({ item }) => {
            const working = restoring === item.source + '-' + item.id;
            return (
              <View style={s.card}>
                <View style={s.photoBox}>
                  {item.photo_url ? <Image source={{ uri: item.photo_url }} style={s.photo} /> : <Ionicons name="paw-outline" size={34} color={accent} />}
                </View>
                <View style={s.petInfo}>
                  <Text style={[s.name, bold]}>{item.name}</Text>
                  <Text style={s.species}>{[item.species, item.breed].filter(Boolean).join(' · ') || 'Pet profile'}</Text>
                  <Text style={s.date}>{archiveDate(item.archived_at)}</Text>
                </View>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Restore ${item.name}`}
                  accessibilityState={{ busy: working, disabled: !!restoring }} disabled={!!restoring} onPress={() => void restore(item)}
                  style={[s.restore, !!restoring && !working && s.disabled]}>
                  {working ? <ActivityIndicator color={accent} /> : <Text style={[s.restoreText, bold]}>Restore</Text>}
                </TouchableOpacity>
              </View>
            );
          }}
          ListEmptyComponent={
            <View style={s.empty}>
              {loading ? <ActivityIndicator color={accent} /> : <Ionicons name={query ? 'search-outline' : 'archive-outline'} size={38} color={accent} />}
              <Text style={[s.emptyTitle, bold]}>{loading ? 'Loading archived pets…' : error ? 'Unable to load pets' : query ? 'No matching pets' : 'No archived pets'}</Text>
              {!loading && !error && <Text style={s.emptyBody}>{query ? 'Try another pet name or breed.' : 'Pets you archive will appear here.'}</Text>}
            </View>
          }
        />
      </View>
    </SafeAreaView>
  );
}

const styles = (tc: typeof colors.light, dark: boolean) => {
  const ink = dark ? tc.text : colors.ink;
  const accent = dark ? colors.eucalyptus : colors.primaryHover;
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: tc.background },
    panel: { ...roundedScreenPanel, marginTop: -panelOverlap, backgroundColor: tc.background },
    controls: { paddingHorizontal: 18, paddingTop: 15 },
    intro: { color: tc.textSecondary, fontSize: 14, lineHeight: 20, marginBottom: 12 },
    search: { minHeight: 43, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: tc.border, backgroundColor: dark ? tc.surface : colors.statStart, flexDirection: 'row', alignItems: 'center', gap: 10 },
    input: { flex: 1, minWidth: 0, fontSize: 14, color: tc.text, paddingVertical: 9 },
    heading: { fontSize: 17, lineHeight: 22, color: ink, marginTop: 18, marginBottom: 12 },
    list: { paddingHorizontal: 14, paddingBottom: 24, flexGrow: 1 },
    card: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 13, marginBottom: 10, borderRadius: 17, borderWidth: 1, borderColor: tc.border, backgroundColor: tc.surface },
    photoBox: { width: 82, height: 78, borderRadius: 12, backgroundColor: dark ? tc.background : colors.primarySoft, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
    photo: { width: '100%', height: '100%' },
    petInfo: { flex: 1, minWidth: 0, borderLeftWidth: 1, borderColor: tc.border, paddingLeft: 10 },
    name: { fontSize: 21, lineHeight: 25, color: ink },
    species: { fontSize: 13, lineHeight: 17, color: tc.textSecondary, marginTop: 2 },
    date: { fontSize: 12, lineHeight: 17, color: tc.textMuted, marginTop: 5 },
    restore: { minWidth: 76, minHeight: 39, borderRadius: 11, borderColor: accent, borderWidth: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8, paddingVertical: 7 },
    restoreText: { color: accent, fontSize: 14, textAlign: 'center' },
    disabled: { opacity: 0.55 },
    error: { color: dark ? colors.dangerTextDark : colors.dangerText, marginBottom: 11, fontSize: 13 },
    empty: { alignItems: 'center', padding: 24, gap: 9 },
    emptyTitle: { fontSize: 16, color: ink },
    emptyBody: { fontSize: 13, lineHeight: 19, color: tc.textMuted, textAlign: 'center' },
  });
};
