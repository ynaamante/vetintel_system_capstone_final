import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, TextInput, Image, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import AppHeader from '../components/AppHeader';
import { roundedScreenPanel } from '../components/HeaderSurface';
import * as ImagePicker from 'expo-image-picker';
import Toast from 'react-native-toast-message';
import { useTheme } from '../context/ThemeContext';
import { colors } from '../theme/colors';
import { mockPets } from '../data/mockData';

const SYMPTOMS = ['Vomiting', 'Diarrhea', 'Loss of appetite', 'Coughing', 'Sneezing', 'Itching / skin irritation', 'Limping / difficulty walking', 'Low energy / weakness', 'Unusual behavior'];
const START_OPTIONS = ['Today', 'Yesterday', '2–3 days ago', '4–7 days ago', 'More than a week ago', 'Not sure'];
const CONDITION_OPTIONS = ['Getting better', 'About the same', 'Getting worse', 'Comes and goes'];
const CHANGE_OPTIONS: Record<string, string[]> = {
  Appetite: ['Normal', 'Eating less', 'Not eating', 'Eating more'],
  'Water intake': ['Normal', 'Drinking less', 'Drinking more'],
  'Activity level': ['Normal', 'Less active', 'More active'],
  'Bowel movement': ['Normal', 'Loose', 'Hard', 'No bowel movement', 'Other'],
};

export default function ReportSymptomsScreen({ route, navigation }: any) {
  const { colors: tc, isDark } = useTheme();
  const pet = route.params?.pet || mockPets.find((item: any) => String(item.id) === String(route.params?.petId)) || mockPets[0];
  const [selected, setSelected] = useState<string[]>([]);
  const [other, setOther] = useState('');
  const [started, setStarted] = useState('');
  const [condition, setCondition] = useState('');
  const [changes, setChanges] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState('');
  const [media, setMedia] = useState<any[]>([]);
  const [open, setOpen] = useState('');
  const s = styles(tc, isDark);
  const toggle = (value: string) => setSelected(current => current.includes(value) ? current.filter(item => item !== value) : [...current, value]);

  const addMedia = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], allowsMultipleSelection: true, quality: 0.8, selectionLimit: 5 });
      if (!result.canceled) setMedia(current => [...current, ...result.assets].slice(0, 5));
    } catch { Alert.alert('Unable to open photos', 'Please try again.'); }
  };

  const submit = () => {
    if (!selected.length && !other.trim()) { Toast.show({ type: 'error', text1: 'Choose at least one symptom' }); return; }
    if (!started) { Toast.show({ type: 'error', text1: 'When did the symptoms start?' }); return; }
    Toast.show({ type: 'success', text1: 'Symptom report submitted' });
    navigation.goBack();
  };

  const dropdown = (label: string, value: string, options: string[], onSelect: (item: string) => void, placeholder = 'Select an option') => (
    <View style={s.dropdownWrap}>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${label}: ${value || placeholder}`} style={s.dropdown} onPress={() => setOpen(open === label ? '' : label)}>
        <Text style={[s.dropdownText, !value && s.placeholder]}>{value || placeholder}</Text><Ionicons name={open === label ? 'chevron-up' : 'chevron-down'} size={18} color={tc.text} />
      </TouchableOpacity>
      {open === label && <ScrollView style={s.options} nestedScrollEnabled keyboardShouldPersistTaps="handled">{options.map(option => <TouchableOpacity key={option} style={s.option} onPress={() => { onSelect(option); setOpen(''); }}><Text style={s.optionText}>{option}</Text></TouchableOpacity>)}</ScrollView>}
    </View>
  );

  const photo = pet.photo_url || pet.photoUrl;
  return <SafeAreaView style={s.safe} edges={['top', 'left', 'right']}>
    <AppHeader title="Report Symptoms" subtitle="Tell us what you’ve noticed about your pet. This information will be shared with your clinic for review." subtitleLines={2} onBack={() => navigation.goBack()} showActions={false} />
    <ScrollView style={s.panel} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">

      <View style={s.petCard}>{photo ? <Image source={{ uri: photo }} style={s.petPhoto} /> : <View style={s.petPhoto}><Ionicons name="paw-outline" size={28} color={colors.primary} /></View>}<View style={{ flex: 1 }}><Text style={s.petName}>{pet.name}</Text><Text style={s.petDescription}>{[pet.species, pet.breed].filter(Boolean).join(' · ')}</Text></View></View>

      <Text style={s.sectionHeading}>1. What symptoms have you noticed?</Text><Text style={s.helper}>Select all that apply.</Text>
      <View style={s.symptomGrid}>{SYMPTOMS.map(item => { const active = selected.includes(item); return <TouchableOpacity key={item} onPress={() => toggle(item)} style={[s.symptom, active && s.symptomActive]}><View style={[s.checkbox, active && s.checkboxActive]}>{active && <Ionicons name="checkmark" size={15} color={colors.white} />}</View><Text style={s.symptomText}>{item}</Text></TouchableOpacity>; })}</View>
      <TouchableOpacity onPress={() => toggle('Other')} style={[s.symptom, s.otherToggle, selected.includes('Other') && s.symptomActive]}><View style={[s.checkbox, selected.includes('Other') && s.checkboxActive]}>{selected.includes('Other') && <Ionicons name="checkmark" size={15} color={colors.white} />}</View><Text style={s.symptomText}>Other (please specify)</Text></TouchableOpacity>
      {selected.includes('Other') && <TextInput value={other} onChangeText={setOther} maxLength={100} placeholder="Describe the symptom" placeholderTextColor={tc.textMuted} style={[s.input, { marginTop: 8 }]} />}

      <View style={[s.twoColumns, (open === 'Started' || open === 'Condition') && s.dropdownLayer]}><View style={[s.field, open === 'Started' && s.dropdownLayer]}><Text style={s.sectionHeading}>2. When did it start?</Text>{dropdown('Started', started, START_OPTIONS, setStarted)}</View><View style={[s.field, open === 'Condition' && s.dropdownLayer]}><Text style={s.sectionHeading}>3. How is your pet now?</Text>{dropdown('Condition', condition, CONDITION_OPTIONS, setCondition)}</View></View>
      <Text style={s.sectionHeading}>4. Any changes in daily activities?</Text><Text style={s.helper}>Let us know about any noticeable changes.</Text>
      <View style={[s.changeGrid, Object.keys(CHANGE_OPTIONS).includes(open) && s.dropdownLayer]}>{Object.entries(CHANGE_OPTIONS).map(([label, options]) => <View key={label} style={[s.changeField, open === label && s.dropdownLayer]}><Text style={s.fieldLabel}>{label}</Text>{dropdown(label, changes[label] || '', options, value => setChanges(current => ({ ...current, [label]: value })), 'Select')}</View>)}</View>

      <Text style={s.sectionHeading}>5. Additional information <Text style={s.optional}>(Optional)</Text></Text>
      <TextInput value={notes} onChangeText={setNotes} maxLength={500} multiline textAlignVertical="top" placeholder="Provide more details about your pet’s condition, behavior, or any treatment you’ve given." placeholderTextColor={tc.textMuted} style={[s.input, s.notes]} />
      <Text style={s.counter}>{notes.length} / 500</Text>

      <Text style={s.sectionHeading}>6. Attach photos or videos <Text style={s.optional}>(Optional)</Text></Text><Text style={s.helper}>Photos or short videos can help your veterinarian understand the concern.</Text>
      <TouchableOpacity style={s.upload} onPress={addMedia}><Ionicons name="cloud-upload-outline" size={28} color={colors.primary} /><View><Text style={s.uploadTitle}>Tap to upload photos or videos</Text><Text style={s.uploadHint}>JPG, PNG, MP4 · Up to 5 files</Text></View></TouchableOpacity>
      {!!media.length && <View style={s.mediaList}>{media.map((item, index) => <View key={`${item.uri}-${index}`} style={s.mediaItem}><Ionicons name={item.type === 'video' ? 'videocam-outline' : 'image-outline'} size={17} color={colors.primary} /><Text numberOfLines={1} style={s.mediaName}>{item.fileName || `Attachment ${index + 1}`}</Text><TouchableOpacity accessibilityLabel="Remove attachment" onPress={() => setMedia(current => current.filter((_, i) => i !== index))}><Ionicons name="close-circle" size={20} color={tc.textMuted} /></TouchableOpacity></View>)}</View>}

      <View style={s.emergency}><Ionicons name="warning-outline" size={25} color={colors.danger} /><View style={{ flex: 1 }}><Text style={s.emergencyTitle}>Emergency notice</Text><Text style={s.emergencyText}>For serious symptoms such as difficulty breathing, collapse, seizures, or severe bleeding, contact a veterinary clinic right away.</Text></View></View>
      <TouchableOpacity style={s.submit} onPress={submit}><Text style={s.submitText}>Submit Symptom Report</Text></TouchableOpacity>
    </ScrollView>
  </SafeAreaView>;
}

const styles = (tc: any, dark: boolean) => StyleSheet.create({
  safe: { flex: 1, backgroundColor: tc.background }, panel: { ...roundedScreenPanel, backgroundColor: tc.background },
  content: { paddingHorizontal: 18, paddingTop: 32, paddingBottom: 30 },
  petCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: dark ? tc.surface : '#D8F6F2', borderRadius: 13, padding: 10, marginBottom: 17 }, petPhoto: { width: 58, height: 58, borderRadius: 9, backgroundColor: dark ? tc.background : '#FFFFFF', alignItems: 'center', justifyContent: 'center' }, petName: { fontSize: 19, fontWeight: '700', color: tc.text }, petDescription: { fontSize: 13, color: tc.textSecondary, marginTop: 2 },
  sectionHeading: { fontSize: 16, lineHeight: 21, fontWeight: '700', color: tc.text, marginTop: 22 }, helper: { color: tc.textSecondary, fontSize: 13, lineHeight: 18, marginTop: 3, marginBottom: 14 }, symptomGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, symptom: { flexDirection: 'row', alignItems: 'center', gap: 9, width: '30%', minHeight: 42, borderWidth: 1, borderColor: dark ? tc.border : '#A8D1CC', borderRadius: 9, backgroundColor: dark ? tc.surface : '#F6FBFA', paddingHorizontal: 9, paddingVertical: 7 }, symptomActive: { backgroundColor: dark ? '#1E4140' : '#D8F6F2', borderColor: colors.primary }, checkbox: { width: 19, height: 19, borderRadius: 5, borderWidth: 1.5, borderColor: dark ? tc.textMuted : '#527875', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }, checkboxActive: { backgroundColor: colors.primary, borderColor: colors.primary }, symptomText: { flex: 1, fontSize: 12, lineHeight: 15, color: tc.text }, otherToggle: { width: '100%', marginTop: 8 },
  twoColumns: { flexDirection: 'row', gap: 12, marginTop: 10 }, dropdownLayer: { zIndex: 20, elevation: 20 }, field: { flex: 1, minWidth: 0 }, dropdownWrap: { marginTop: 7 }, dropdown: { minHeight: 42, borderRadius: 9, borderWidth: 1, borderColor: dark ? tc.border : '#A8D1CC', backgroundColor: dark ? tc.surface : '#F6FBFA', paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 5 }, dropdownText: { fontSize: 13, color: tc.text, flex: 1 }, placeholder: { color: tc.textSecondary }, options: { position: 'absolute', top: 46, left: 0, right: 0, maxHeight: 230, zIndex: 30, elevation: 30, borderRadius: 9, backgroundColor: tc.surface, borderWidth: 1, borderColor: tc.border, shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 6, shadowOffset: { width: 0, height: 3 } }, option: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 11, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: tc.border }, optionText: { color: tc.text, fontSize: 13 },
  changeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 }, changeField: { width: '47%' }, fieldLabel: { fontSize: 12, fontWeight: '700', color: tc.text, marginTop: 3 }, optional: { fontSize: 13, fontWeight: '400', color: tc.textSecondary }, input: { borderWidth: 1, borderColor: dark ? tc.border : '#A8D1CC', borderRadius: 9, backgroundColor: dark ? tc.surface : '#F6FBFA', color: tc.text, fontSize: 14, padding: 11 }, notes: { minHeight: 72, marginTop: 7 }, counter: { textAlign: 'right', fontSize: 11, color: tc.textSecondary, marginTop: 3, marginBottom: 7 }, upload: { minHeight: 72, borderWidth: 1.5, borderStyle: 'dashed', borderColor: dark ? tc.textMuted : '#7EB9B3', borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14, backgroundColor: dark ? tc.surface : '#F6FBFA', marginTop: 7 }, uploadTitle: { fontSize: 13, fontWeight: '700', color: tc.text }, uploadHint: { fontSize: 11, color: tc.textSecondary, marginTop: 3 }, mediaList: { marginTop: 6 }, mediaItem: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 7, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: tc.border }, mediaName: { flex: 1, color: tc.text, fontSize: 13 },
  emergency: { flexDirection: 'row', alignItems: 'flex-start', gap: 11, borderRadius: 11, backgroundColor: dark ? '#402927' : '#FBEDEE', padding: 12, marginTop: 16 }, emergencyTitle: { color: dark ? '#FFB4B4' : '#A52832', fontSize: 14, fontWeight: '700', marginBottom: 2, textTransform: 'capitalize' }, emergencyText: { color: tc.text, fontSize: 12, lineHeight: 17 }, submit: { minHeight: 50, borderRadius: 11, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', marginTop: 14 }, submitText: { color: colors.white, fontSize: 16, fontWeight: '700' },
});
