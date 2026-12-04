import OwnerTabHeader from '../components/OwnerTabHeader';
import { roundedScreenPanel } from '../components/HeaderSurface';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, FlatList, ScrollView, TextInput, BackHandler, Linking } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useFonts } from 'expo-font';
import Svg, { Path } from 'react-native-svg';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Toast from 'react-native-toast-message';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { careTips, CareTip } from '../data/careTips';

import { colors } from '../theme/colors';
import { diseaseGuides, DISEASE_GUIDE, type DiseaseGuide } from '../data/diseaseGuides';

const panelOverlap = roundedScreenPanel.borderTopLeftRadius;
const fonts = { VetIntelCareBold: require('../assets/fonts/Lato-Bold.ttf') };
type Tip = CareTip & { disease?: DiseaseGuide };
const guides: Tip[] = diseaseGuides.map(disease => ({ ...disease, category: DISEASE_GUIDE, listTitle: disease.title, disease }));
const tips: Tip[] = [...careTips, ...guides];
const categories = ['All', DISEASE_GUIDE, 'Nutrition', 'Exercise', 'Grooming', 'Dental', 'General', 'Safety'];

function TipIcon({ tip, size = 26 }: { tip: CareTip; size?: number }) {
  if (tip.icon === 'exercise') return <Svg width={size} height={size} viewBox="0 0 32 32" fill="none" stroke={colors.primaryHover} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round"><Path d="m3 17 4-2 6 1 6-5 1-6 3 3 4 1 2 4-4 2-4-1-3 7-5 1-3 7H7l2-9-3 1-3 6H1l2-10ZM3 11H0M5 7H2" /></Svg>;
  if (tip.icon === 'dental') return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={colors.primaryHover} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round"><Path d="M12 4C9 1 4 3 5 8c.4 2 1.8 3.7 2 6 .2 3 1 6 2.3 6 1 0 1-6 2.7-6s1.7 6 2.7 6C16 20 16.8 17 17 14c.2-2.3 1.6-4 2-6 1-5-4-7-7-4ZM9 4l4 2" /></Svg>;
  if (tip.icon === 'emergency') return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={colors.primaryHover} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round"><Path d="M5 3v5a5 5 0 0 0 10 0V3M4 3h3M13 3h3M10 13v3a4 4 0 0 0 8 0v-2" /><Path d="M20 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z" /></Svg>;
  const icons: Record<CareTip['icon'], keyof typeof Ionicons.glyphMap> = { exercise: 'walk-outline', water: 'water-outline', grooming: 'brush-outline', dental: 'medical-outline', food: 'nutrition-outline', weight: 'scale-outline', play: 'tennisball-outline', paw: 'paw-outline', vet: 'medkit-outline', shield: 'shield-checkmark-outline', illness: 'pulse-outline', emergency: 'medkit-outline' };
  return <Ionicons name={icons[tip.icon]} size={size} color={colors.primaryHover} />;
}
export default function HealthTipsScreen({ navigation, route }: any) {
  const { colors: tc, isDark } = useTheme();
  const { user } = useAuth();
  const [fontLoaded] = useFonts(fonts);
  const bold = { fontFamily: fontLoaded ? 'VetIntelCareBold' : undefined, fontWeight: fontLoaded ? 'normal' as const : '700' as const };
  const fromAdvisory = route.params?.category === DISEASE_GUIDE;
  const linkedGuide = guides.find(guide => guide.id === route.params?.guideId);
  const [category, setCategory] = useState(fromAdvisory ? DISEASE_GUIDE : 'All');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Tip | null>(linkedGuide || null);
  const [saved, setSaved] = useState<string[]>([]);
  const [savedOnly, setSavedOnly] = useState(false);
  const [ready, setReady] = useState(false);
  const savedRef = useRef<string[]>([]);
  const writes = useRef(Promise.resolve());
  const storageKey = 'health-tips-saved:' + (user?.id || user?.email || '');
  const currentKey = useRef(storageKey);
  currentKey.current = storageKey;
  const s = styles(tc, isDark);
  const accent = isDark ? colors.eucalyptus : colors.primaryHover;
  useEffect(() => {
    if (!fromAdvisory) return;
    setCategory(DISEASE_GUIDE);
    setSearch('');
    setSavedOnly(false);
    setSelected(linkedGuide || null);
  }, [fromAdvisory, linkedGuide, route.params?.alertId]);
  useEffect(() => {
    let active = true;
    setReady(false); setSaved([]); savedRef.current = [];
    void AsyncStorage.getItem(storageKey).then(value => {
      if (!active) return;
      let ids: string[] = [];
      try { const parsed = JSON.parse(value || '[]'); if (Array.isArray(parsed)) ids = parsed.filter(id => typeof id === 'string' && tips.some(tip => tip.id === id)); } catch {}
      savedRef.current = ids; setSaved(ids); setReady(true);
    }).catch(() => { if (active) { setReady(true); Toast.show({ type: 'error', text1: 'Unable to load saved tips.' }); } });
    return () => { active = false; };
  }, [storageKey]);
  useFocusEffect(useCallback(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (selected && !fromAdvisory) { setSelected(null); return true; }
      return false;
    });
    return () => subscription.remove();
  }, [selected, fromAdvisory]));
  const toggleSave = (id: string) => {
    if (!ready) return;
    const next = savedRef.current.includes(id) ? savedRef.current.filter(value => value !== id) : [...savedRef.current, id];
    savedRef.current = next; setSaved(next);
    const key = storageKey;
    writes.current = writes.current.catch(() => {}).then(() => AsyncStorage.setItem(key, JSON.stringify(next))).catch(() => {
      if (currentKey.current === key) Toast.show({ type: 'error', text1: 'Unable to save this preference. Please try again.' });
    });
  };
  const openLink = async (url: string) => {
    try { await Linking.openURL(url); } catch { Toast.show({ type: 'error', text1: 'Unable to open the reference.' }); }
  };
  const back = () => {
    if (selected && !fromAdvisory) setSelected(null);
    else if (navigation.canGoBack()) navigation.goBack();
    else navigation.navigate('HomeOverview');
  };
  const query = search.trim().toLowerCase();
  const shown = tips.filter(tip => tip.id !== 'emergency'
    && (category === 'All' ? !tip.disease || !!query || savedOnly : tip.category === category)
    && (!savedOnly || saved.includes(tip.id))
    && (!query || [tip.title, tip.listTitle, tip.category, tip.preview, tip.why, tip.disease?.affected, ...tip.guidance, tip.when].join(' ').toLowerCase().includes(query)));
  const emergency = careTips.find(tip => tip.id === 'emergency');
  const bookmark = (tip: Tip) => {
    const active = saved.includes(tip.id);
    return (
      <TouchableOpacity disabled={!ready} accessibilityRole="button" accessibilityLabel={(active ? 'Unsave ' : 'Save ') + tip.listTitle}
        accessibilityState={{ selected: active }} onPress={event => { event.stopPropagation(); toggleSave(tip.id); }} style={s.bookmark}>
        <Ionicons name={active ? 'bookmark' : 'bookmark-outline'} size={19} color={accent} />
      </TouchableOpacity>
    );
  };
  const tags = (tip: Tip) => (
    <View style={s.tags}>
      <Text style={[s.tag, bold]}>{tip.disease?.affected || tip.category}</Text>
      {!!tip.disease && <Text style={[s.riskTag, bold]}>{tip.disease.classification.split(' · ').slice(1).join(' · ')}</Text>}
    </View>
  );
  const section = (title: string, content: React.ReactNode, tinted = false) => (
    <View style={[s.detailSection, tinted && s.tinted]}>
      <Text accessibilityRole="header" style={[s.sectionTitle, bold]}>{title}</Text>
      {content}
    </View>
  );
  const bullets = (lines: string[]) => lines.map(line => (
    <View key={line} style={s.bulletRow}><View style={s.bullet} /><Text style={[s.body, s.flex]}>{line}</Text></View>
  ));
  const sources = selected?.disease?.sources ?? (selected?.source ? [selected.source] : []);

  return <SafeAreaView style={s.safe} edges={['left', 'right']}>
    <OwnerTabHeader title="Health Tips" titleStyle={bold} subtitle="Simple care guidance for your pets." onBack={back} panelOverlap={panelOverlap} />
    <View style={s.panel}>
      {selected ? (
        <ScrollView key={selected.id} contentContainerStyle={s.detail}>
          <View style={s.detailHeading}>
            <View style={s.flex}>
              <Text style={[s.detailCategory, bold]}>{selected.category.toUpperCase()}</Text>
              <Text accessibilityRole="header" style={[s.detailTitle, bold]}>{selected.title}</Text>
              <Text style={s.preview}>{selected.preview}</Text>
              {selected.disease && <Text style={s.classification}>{selected.disease.affected} · {selected.disease.classification}</Text>}
            </View>
            {bookmark(selected)}
          </View>
          {section(selected.disease ? 'What it is' : 'Why it matters', <Text style={s.body}>{selected.why}</Text>, true)}
          {selected.disease && section('How it spreads', bullets(selected.disease.spread))}
          {selected.disease && section('Signs to watch for', bullets(selected.disease.signs))}
          {section(selected.disease ? 'How to protect your pet' : 'Basic guidance', bullets(selected.guidance))}
          {section('When to ask your vet', <>
            <Text style={s.body}>{selected.when}</Text>
            {!!selected.urgent && <Text style={[s.urgentTip, bold]}>{selected.urgent}</Text>}
          </>)}
          {selected.disease?.exposure && section('If a person is bitten or scratched', <Text style={s.body}>{selected.disease.exposure}</Text>, true)}
          {selected.id === 'emergency' && <Text style={[s.urgent, bold]}>For emergencies, call or visit a veterinary clinic immediately.</Text>}
          <View style={s.disclaimer}>
            <Ionicons name="information-circle-outline" size={21} color={accent} />
            <Text style={[s.body, s.flex]}>{selected.disease?.disclaimer || 'General guidance only. For personalized advice, follow your veterinarian’s recommendations.'}</Text>
          </View>
          <TouchableOpacity accessibilityRole="button" style={s.contact} onPress={() => navigation.navigate('Messages')}>
            <Ionicons name="call-outline" size={20} color={colors.white} /><Text style={[s.contactText, bold]}>Contact your clinic</Text>
          </TouchableOpacity>
          {sources.length > 0 && (
            <View style={s.sources}>
              <Text style={[s.sourceLabel, bold]}>{sources.length === 1 ? 'SOURCE' : 'SOURCES'}</Text>
              {sources.map(source => (
                <TouchableOpacity key={source.url} accessibilityRole="link" onPress={() => void openLink(source.url)} style={s.source}>
                  <Text style={[s.sourceText, s.flex]}>{source.title}</Text><Ionicons name="open-outline" size={17} color={accent} />
                </TouchableOpacity>
              ))}
            </View>
          )}
        </ScrollView>
      ) : (
        <>
          <View style={s.search}>
            <Ionicons name="search-outline" size={19} color={tc.textMuted} />
            <TextInput accessibilityLabel="Search health tips" value={search} onChangeText={setSearch}
              placeholder="Search health tips" placeholderTextColor={tc.textMuted} style={s.input} />
            {!!search && <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => setSearch('')}>
              <Ionicons name="close-circle-outline" size={18} color={tc.textMuted} />
            </TouchableOpacity>}
          </View>
          <View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.categories}>
              {categories.map(cat => (
                <TouchableOpacity key={cat} accessibilityRole="button" accessibilityState={{ selected: cat === category }}
                  onPress={() => setCategory(cat)} style={[s.category, cat === category && s.categoryActive]}>
                  <Text style={[s.categoryText, cat === category && [s.categoryTextActive, bold]]}>{cat}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
          <View style={s.listHeading}>
            <View style={s.flex}>
              <Text accessibilityRole="header" style={[s.listTitle, bold]}>{savedOnly ? 'Saved tips' : category === DISEASE_GUIDE ? DISEASE_GUIDE : query ? 'Search results' : 'Care essentials'}</Text>
              {category === DISEASE_GUIDE && !savedOnly && <Text style={s.preview}>Learn how common diseases spread, what to watch for, and how to protect your pet.</Text>}
            </View>
            <TouchableOpacity accessibilityRole="button" accessibilityState={{ selected: savedOnly }} onPress={() => setSavedOnly(value => !value)} style={s.saved}>
              <Ionicons name={savedOnly ? 'bookmark' : 'bookmark-outline'} size={18} color={accent} />
              <Text style={[s.savedText, bold]}>{savedOnly ? 'All tips' : 'Saved'}</Text>
            </TouchableOpacity>
          </View>
          <FlatList data={shown} keyExtractor={tip => tip.id} keyboardShouldPersistTaps="handled" contentContainerStyle={s.list}
            renderItem={({ item }) => (
              <View style={s.card}>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel={'Read ' + item.listTitle} style={s.cardLink} onPress={() => setSelected(item)}>
                  <View style={[s.cardIcon, item.disease && s.diseaseIcon]}><TipIcon tip={item} /></View>
                  <View style={s.cardText}>
                    <Text style={[s.cardTitle, bold]}>{item.listTitle}</Text>
                    {tags(item)}
                    <Text numberOfLines={3} style={s.preview}>{item.preview}</Text>
                  </View>
                </TouchableOpacity>
                {bookmark(item)}
              </View>
            )}
            ListEmptyComponent={<View style={s.empty}><Ionicons name={savedOnly ? 'bookmark-outline' : 'search-outline'} size={32} color={tc.textMuted} />
              <Text style={s.preview}>{savedOnly ? 'No saved tips match your filters.' : 'No tips match your search.'}</Text></View>}
            ListFooterComponent={category !== DISEASE_GUIDE && !query && !savedOnly && emergency ? (
              <TouchableOpacity accessibilityRole="button" style={s.vetCallout} onPress={() => setSelected(emergency)}>
                <TipIcon tip={emergency} /><View style={s.flex}><Text style={[s.cardTitle, bold]}>When to call your vet</Text><Text style={s.preview}>{emergency.preview}</Text></View>
                <Ionicons name="chevron-forward" size={17} color={accent} />
              </TouchableOpacity>
            ) : null} />
        </>
      )}
    </View>
  </SafeAreaView>;
}

const styles = (tc: typeof colors.light, dark: boolean) => {
  const ink = dark ? tc.text : colors.ink;
  const accent = dark ? colors.eucalyptus : colors.primaryHover;
  const mint = dark ? tc.surface : colors.hoverMenu;
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: tc.background },
    panel: { ...roundedScreenPanel, marginTop: -panelOverlap, backgroundColor: tc.background },
    flex: { flex: 1 },
    search: { marginHorizontal: 13, marginTop: 10, minHeight: 37, borderRadius: 18, borderWidth: 1, borderColor: tc.border, backgroundColor: dark ? tc.surface : colors.statStart, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 11 },
    input: { flex: 1, minWidth: 0, fontSize: 13, color: tc.text, paddingVertical: 6 },
    categories: { paddingHorizontal: 13, paddingTop: 8, paddingBottom: 11, gap: 6 },
    category: { minHeight: 29, justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: tc.border, borderRadius: 15, paddingHorizontal: 10, paddingVertical: 5, backgroundColor: tc.surface },
    categoryActive: { backgroundColor: colors.primaryHover, borderColor: colors.primaryHover },
    categoryText: { fontSize: 12, color: ink },
    categoryTextActive: { color: colors.white },
    listHeading: { flexDirection: 'row', alignItems: 'flex-start', gap: 9, paddingHorizontal: 15, paddingBottom: 9 },
    listTitle: { fontSize: 19, lineHeight: 24, color: ink },
    saved: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 5 },
    savedText: { color: accent, fontSize: 13 },
    list: { paddingHorizontal: 12, paddingBottom: 18 },
    card: { flexDirection: 'row', alignItems: 'flex-start', borderRadius: 13, borderWidth: 1, borderColor: tc.border, padding: 6, marginBottom: 6, backgroundColor: tc.surface, minHeight: 62 },
    cardLink: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48 },
    cardIcon: { width: 44, height: 42, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
    diseaseIcon: { backgroundColor: mint },
    cardText: { flex: 1, minWidth: 0, borderLeftWidth: 1, borderColor: tc.border, paddingLeft: 8 },
    cardTitle: { color: ink, fontSize: 15, lineHeight: 19 },
    tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginVertical: 3 },
    tag: { fontSize: 10, lineHeight: 14, paddingHorizontal: 6, borderRadius: 8, backgroundColor: dark ? colors.primarySoftDark : colors.primarySoft, color: accent },
    riskTag: { fontSize: 10, lineHeight: 14, paddingHorizontal: 6, borderRadius: 8, backgroundColor: dark ? tc.surface : colors.dangerBg, color: dark ? colors.dangerTextDark : colors.dangerText },
    preview: { color: tc.textSecondary, fontSize: 12, lineHeight: 16 },
    bookmark: { paddingHorizontal: 7, paddingVertical: 5, alignSelf: 'flex-start' },
    vetCallout: { flexDirection: 'row', alignItems: 'center', gap: 9, backgroundColor: mint, borderRadius: 11, marginTop: 5, padding: 10 },
    empty: { padding: 24, alignItems: 'center', gap: 9 },
    detail: { paddingHorizontal: 15, paddingTop: 12, paddingBottom: 26 },
    detailHeading: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingBottom: 12, borderBottomWidth: 1, borderColor: tc.border, marginBottom: 9 },
    detailCategory: { color: accent, fontSize: 12, lineHeight: 17 },
    detailTitle: { color: ink, fontSize: 23, lineHeight: 29, marginBottom: 3 },
    classification: { color: accent, fontSize: 12, lineHeight: 16, marginTop: 6 },
    detailSection: { borderBottomWidth: 1, borderColor: tc.border, paddingHorizontal: 5, paddingVertical: 9, marginBottom: 5 },
    tinted: { borderBottomWidth: 0, backgroundColor: mint, borderRadius: 9, paddingHorizontal: 12 },
    sectionTitle: { color: ink, fontSize: 17, lineHeight: 22, marginBottom: 3 },
    body: { color: tc.text, fontSize: 14, lineHeight: 20 },
    bulletRow: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', marginBottom: 3 },
    bullet: { width: 6, height: 6, borderRadius: 3, marginTop: 7, backgroundColor: accent },
    disclaimer: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, backgroundColor: mint, borderRadius: 9, marginVertical: 10 },
    contact: { minHeight: 43, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 9, padding: 8, backgroundColor: colors.primaryHover },
    contactText: { color: colors.white, fontSize: 15 },
    urgent: { color: dark ? colors.dangerTextDark : colors.dangerText, fontSize: 14, lineHeight: 19 },
    urgentTip: { alignSelf: 'flex-start', color: accent, backgroundColor: mint, borderRadius: 7, paddingHorizontal: 6, paddingVertical: 3, marginTop: 6, fontSize: 13 },
    sources: { borderTopWidth: 1, borderColor: tc.border, marginTop: 13, paddingTop: 8 },
    sourceLabel: { fontSize: 11, color: tc.textMuted },
    source: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingVertical: 7 },
    sourceText: { color: accent, fontSize: 13, lineHeight: 18, textDecorationLine: 'underline' },
  });
};
