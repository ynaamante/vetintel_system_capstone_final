import OwnerTabHeader from '../components/OwnerTabHeader';
import PetBirthDatePicker from '../components/PetBirthDatePicker';
import { roundedScreenPanel } from '../components/HeaderSurface';
import React, { useCallback, useRef, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView, StyleSheet, Image, ActivityIndicator, Alert, Keyboard, Linking, Platform, Modal, type KeyboardTypeOptions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFonts } from 'expo-font';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import Toast from 'react-native-toast-message';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { ownerCareApi, petsApi } from '../services/api';
import { savePetPhoto } from '../services/petPhoto';
import { colors } from '../theme/colors';

const fonts = { PetLayaEditPetBold: require('../assets/fonts/Lato-Bold.ttf') };
const panelOverlap = roundedScreenPanel.borderTopLeftRadius;
const speciesOptions = ['Dog', 'Cat', 'Rabbit', 'Bird', 'Other'];
const dateFromIso = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null;
};

const petDraft = (pet: any) => ({
  name: pet.name || '', species: pet.species || '', breed: pet.breed || '', color: pet.color || '', weight: String(pet.weight ?? ''),
  birth_date: pet.birth_date ? String(pet.birth_date).slice(0, 10) : '', age: String(pet.age ?? ''), sex: pet.sex || 'unknown',
});

export default function EditPetProfileScreen({ route, navigation }: any) {
  const [pet, setPet] = useState<any>(route.params?.pet || {});
  const petId = route.params?.petId ?? pet.id;
  const clinicPet = route.params?.source === 'clinic' || pet.source === 'clinic';
  const { token } = useAuth();
  const { colors: tc, isDark } = useTheme();
  const [draft, setDraft] = useState(() => petDraft(pet));
  const [photo, setPhoto] = useState(pet.photo_url || pet.photoUrl || '');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [speciesOpen, setSpeciesOpen] = useState(false);
  const [customSpecies, setCustomSpecies] = useState(false);
  const [editingDate, setEditingDate] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const draftTouched = useRef(false);
  const [fontLoaded] = useFonts(fonts);
  const s = styles(tc, isDark, fontLoaded);
  const accent = isDark ? colors.eucalyptus : colors.primary;
  const update = (key: keyof typeof draft, value: string) => {
    draftTouched.current = true;
    setDraft(current => ({ ...current, [key]: value }));
  };

  useFocusEffect(useCallback(() => {
    if (!clinicPet || !token) return;
    let active = true;
    ownerCareApi.overview(token).then(data => {
      const latestPet = data.clinicPets?.find((item: any) => String(item.id) === String(petId));
      if (!active || !latestPet) return;
      setPet(latestPet);
      if (!draftTouched.current) setDraft(petDraft(latestPet));
      setPhoto(latestPet.photo_url || '');
    }).catch(() => {});
    return () => { active = false; };
  }, [clinicPet, token, petId]));

  const changePhoto = async () => {
    if (!token || uploading) return;
    setUploading(true);
    try {
      if (Platform.OS !== 'web') {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          Alert.alert('Photo access needed', 'Allow photo access to choose a pet picture.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Open settings', onPress: () => { void Linking.openSettings(); } }]);
          return;
        }
      }
      const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 1 });
      if (picked.canceled || !picked.assets?.[0]) return;
      const asset = picked.assets[0];
      const resize = Math.max(asset.width, asset.height) > 800 ? [{ resize: asset.width >= asset.height ? { width: 800 } : { height: 800 } }] : [];
      const image = await ImageManipulator.manipulateAsync(asset.uri, resize, { compress: 0.75, format: ImageManipulator.SaveFormat.JPEG, base64: true });
      if (!image.base64) throw new Error('Unable to read this photo. Please choose another image.');
      const saved = await savePetPhoto(String(petId), clinicPet, `data:image/jpeg;base64,${image.base64}`, token);
      setPhoto(saved.photo_url || saved.photoUrl || photo);
      Toast.show({ type: 'success', text1: 'Pet photo updated' });
    } catch (failure: any) { setError(failure.message || 'Unable to update the pet photo.'); }
    finally { setUploading(false); }
  };

  const save = async () => {
    if (!token || saving || uploading) return;
    if (!draft.name.trim()) { setError('Enter your pet’s name.'); return; }
    const validBirthDate = dateFromIso(draft.birth_date);
    if (clinicPet && draft.birth_date && (!validBirthDate || validBirthDate.getTime() > Date.now())) {
      setError('Enter a valid date of birth in YYYY-MM-DD format.');
      return;
    }
    setSaving(true); setError('');
    try {
      const updates = clinicPet ? draft : { name: draft.name, breed: draft.breed, age: draft.age, weight: draft.weight, color: draft.color };
      const updated = clinicPet ? await ownerCareApi.updatePet(String(petId), updates, token) : await petsApi.update(String(petId), updates, token);
      Toast.show({ type: 'success', text1: 'Pet profile updated' });
      if (clinicPet || route.params?.returnTo === 'PetProfile') navigation.goBack();
      else navigation.navigate('PetDetails', { petId, pet: { ...pet, ...updated, photo_url: photo }, openEdit: false });
    } catch (failure: any) { setError(failure.message || 'Unable to save the pet profile.'); }
    finally { setSaving(false); }
  };

  const birthDate = dateFromIso(draft.birth_date);
  const today = new Date();
  let months = birthDate
    ? (today.getFullYear() - birthDate.getUTCFullYear()) * 12 + today.getMonth() - birthDate.getUTCMonth() - Number(today.getDate() < birthDate.getUTCDate())
    : 0;
  months = Math.max(0, months);
  const age = months < 12 ? `${months} month${months === 1 ? '' : 's'}` : `${Math.floor(months / 12)} year${months < 24 ? '' : 's'}`;
  const displayDate = birthDate?.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const locked = saving || uploading;
  const field = (key: keyof typeof draft, label: string, placeholder: string, keyboardType: KeyboardTypeOptions = 'default', half = false, maxLength = 120) => (
    <View style={[s.field, half && s.fieldHalf]}>
      <Text style={s.label}>{label}{key === 'name' && <Text style={s.required}> *</Text>}</Text>
      <TextInput accessibilityLabel={label} editable={!saving} value={draft[key]} onChangeText={value => update(key, value)}
        keyboardType={keyboardType} maxLength={maxLength} placeholder={placeholder} placeholderTextColor={tc.textMuted} style={s.input} />
    </View>
  );

  return (
    <SafeAreaView style={s.safe} edges={['left', 'right', 'bottom']}>
      <OwnerTabHeader title="Edit Pet Profile" titleStyle={s.headerTitle} onBack={() => navigation.goBack()} panelOverlap={panelOverlap} showActions={false} />
      <View style={s.panel}>
        <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          <View style={s.photoCard}>
            {photo ? <Image source={{ uri: photo }} style={s.photo} /> : <View style={s.photo}><Ionicons name="paw-outline" size={35} color={accent} /></View>}
            <View style={s.photoCopy}>
              <Text style={s.petName}>{draft.name || 'Your pet'}</Text>
              <Text style={s.photoHint}>{draft.breed || draft.species || 'Pet profile'}</Text>
              <TouchableOpacity accessibilityRole="button" disabled={locked} onPress={() => void changePhoto()} style={s.photoButton}>
                {uploading ? <ActivityIndicator size="small" color={accent} /> : <Text style={s.photoButtonText}>Change photo</Text>}
              </TouchableOpacity>
            </View>
          </View>

          <Text accessibilityRole="header" style={s.sectionTitle}>Basic Information</Text>
          {field('name', 'Pet name', 'Enter pet name', 'default', false, 100)}
          {clinicPet && (
            <View style={s.field}>
              <Text style={s.label}>Species</Text>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Species, ${draft.species || 'Choose species'}`}
                accessibilityState={{ expanded: speciesOpen }} disabled={saving} onPress={() => setSpeciesOpen(true)} style={[s.input, s.picker]}>
                <Text style={[s.pickerText, !draft.species && s.placeholder]}>{draft.species || 'Choose species'}</Text>
                <Ionicons name="chevron-down" size={17} color={tc.textSecondary} />
              </TouchableOpacity>
              {customSpecies && <TextInput accessibilityLabel="Other species" autoFocus editable={!saving} style={[s.input, s.customSpecies]}
                value={draft.species} maxLength={80} onChangeText={value => update('species', value)} placeholder="Enter species" placeholderTextColor={tc.textMuted} />}
            </View>
          )}
          {field('breed', 'Breed', 'Enter breed', 'default', false, 80)}
          {clinicPet && (
            <View style={s.field}>
              <Text style={s.label}>Date of birth</Text>
              <View style={[s.input, s.dateField]}>
                <TextInput accessibilityLabel="Date of birth, YYYY-MM-DD" editable={!saving}
                  value={editingDate ? draft.birth_date : (displayDate || draft.birth_date)} onChangeText={value => update('birth_date', value)}
                  onFocus={() => setEditingDate(true)} onBlur={() => setEditingDate(false)}
                  maxLength={editingDate ? 10 : undefined} placeholder="YYYY-MM-DD" placeholderTextColor={tc.textMuted} style={s.dateInput} />
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Open birth date calendar" disabled={saving} onPress={() => {
                  Keyboard.dismiss();
                  setCalendarOpen(true);
                }} style={s.calendar}>
                  <Ionicons name="calendar-outline" size={20} color={accent} />
                </TouchableOpacity>
              </View>
              {!!birthDate && birthDate.getTime() <= Date.now() && <Text style={s.ageHint}>{`Age: ${age} · Automatically calculated`}</Text>}
            </View>
          )}
          {(!clinicPet || !draft.birth_date) && field('age', 'Age (years)', 'Not recorded', 'decimal-pad', false, 40)}
          <View style={s.fieldsRow}>
            {field('weight', 'Weight (kg)', 'Enter weight', 'decimal-pad', true, 20)}
            {field('color', 'Color', 'Enter color', 'default', true, 80)}
          </View>
          {clinicPet && (
            <>
              <Text style={s.label}>Sex</Text>
              <View style={s.sexRow} accessibilityRole="radiogroup">
                {['male', 'female', 'unknown'].map(value => {
                  const active = draft.sex === value;
                  return <TouchableOpacity key={value} accessibilityRole="radio" accessibilityState={{ checked: active }}
                    disabled={saving} onPress={() => update('sex', value)} style={[s.sexChoice, active && s.sexChoiceActive]}>
                    <Text style={[s.sexText, active && s.sexTextActive]}>{value.charAt(0).toUpperCase() + value.slice(1)}</Text>
                  </TouchableOpacity>;
                })}
              </View>
            </>
          )}
        </ScrollView>
        <View style={s.footer}>
          {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
          <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: locked, busy: saving }} disabled={locked}
            onPress={() => void save()} style={[s.saveButton, locked && s.disabled]}>
            <LinearGradient colors={[colors.primary, colors.primaryHover]} style={s.saveFill}>
              {saving ? <ActivityIndicator color={colors.white} /> : <Text style={s.saveText}>Save Changes</Text>}
            </LinearGradient>
          </TouchableOpacity>
        </View>
      </View>

      {calendarOpen && (
        <PetBirthDatePicker selected={draft.birth_date}
          initialDate={birthDate && birthDate.getTime() <= today.getTime() ? birthDate : null}
          onClose={() => setCalendarOpen(false)} onSelect={value => {
            update('birth_date', value);
            setEditingDate(false);
            setCalendarOpen(false);
          }} />
      )}
      <Modal visible={speciesOpen} transparent animationType="fade" onRequestClose={() => setSpeciesOpen(false)}>
        <View style={s.modalBackdrop}>
          <View style={s.modalCard}>
            <Text accessibilityRole="header" style={s.sectionTitle}>Choose species</Text>
            {[...speciesOptions, 'Enter another species'].map(option => (
              <TouchableOpacity key={option} accessibilityRole="button" style={s.option} onPress={() => {
                const custom = option === 'Enter another species';
                setSpeciesOpen(false);
                setCustomSpecies(custom);
                if (!custom) update('species', option);
              }}>
                <Text style={s.pickerText}>{option}</Text>
              </TouchableOpacity>
            ))}
            <TouchableOpacity accessibilityRole="button" style={s.option} onPress={() => setSpeciesOpen(false)}><Text style={s.photoButtonText}>Cancel</Text></TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = (tc: typeof colors.light, dark: boolean, fontLoaded: boolean) => {
  const ink = dark ? tc.text : colors.ink;
  const accent = dark ? colors.eucalyptus : colors.primary;
  const bold = fontLoaded ? { fontFamily: 'PetLayaEditPetBold', fontWeight: 'normal' as const } : { fontWeight: '700' as const };
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: tc.background },
    headerTitle: { ...bold, fontSize: 22 },
    panel: { ...roundedScreenPanel, marginTop: -panelOverlap, backgroundColor: tc.background },
    content: { paddingHorizontal: 19, paddingTop: 13, paddingBottom: 15 },
    photoCard: { flexDirection: 'row', alignItems: 'center', gap: 16, borderBottomWidth: 1, borderColor: tc.border, paddingHorizontal: 6, paddingBottom: 12, marginBottom: 11 },
    photo: { width: 96, height: 90, borderRadius: 15, backgroundColor: dark ? tc.surface : colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
    photoCopy: { flex: 1 },
    petName: { ...bold, color: ink, fontSize: 24, lineHeight: 29 },
    photoHint: { color: tc.textSecondary, fontSize: 14, lineHeight: 19, marginTop: 2 },
    photoButton: { minHeight: 36, alignSelf: 'flex-start', justifyContent: 'center' },
    photoButtonText: { ...bold, color: accent, fontSize: 14 },
    sectionTitle: { ...bold, color: ink, fontSize: 18, lineHeight: 23, marginBottom: 7 },
    field: { minWidth: 0, marginBottom: 9 },
    fieldHalf: { flex: 1 },
    fieldsRow: { flexDirection: 'row', gap: 13 },
    label: { ...bold, color: tc.text, fontSize: 14, lineHeight: 19, marginBottom: 3 },
    required: { color: dark ? colors.dangerTextDark : colors.danger },
    input: { minHeight: 37, borderWidth: 1, borderColor: dark ? tc.border : colors.inputBorder, borderRadius: 8, paddingHorizontal: 11, paddingVertical: 6, backgroundColor: dark ? tc.surface : colors.statStart, color: tc.text, fontSize: 14 },
    picker: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 7 },
    pickerText: { color: tc.text, fontSize: 14, flexShrink: 1 },
    placeholder: { color: tc.textMuted },
    customSpecies: { marginTop: 6 },
    dateField: { flexDirection: 'row', alignItems: 'center', paddingVertical: 0, paddingRight: 2 },
    dateInput: { flex: 1, minWidth: 0, color: tc.text, fontSize: 14, paddingVertical: 6 },
    calendar: { padding: 7 },
    ageHint: { color: tc.textMuted, fontSize: 12, lineHeight: 16, marginTop: 4 },
    sexRow: { flexDirection: 'row', gap: 4, padding: 3, borderRadius: 11, backgroundColor: dark ? colors.primarySoftDark : colors.primarySoft },
    sexChoice: { flex: 1, minHeight: 35, borderRadius: 9, alignItems: 'center', justifyContent: 'center', paddingVertical: 5 },
    sexChoiceActive: { backgroundColor: tc.surface, borderWidth: 1, borderColor: tc.border, elevation: 2, shadowColor: colors.ink, shadowOpacity: 0.09, shadowRadius: 3, shadowOffset: { width: 0, height: 1 } },
    sexText: { color: tc.text, fontSize: 14, textAlign: 'center' },
    sexTextActive: { ...bold, color: accent },
    footer: { paddingHorizontal: 15, paddingTop: 7, paddingBottom: 10, backgroundColor: tc.background },
    error: { color: dark ? colors.dangerTextDark : colors.dangerText, fontSize: 13, marginBottom: 7 },
    saveButton: { borderRadius: 10, overflow: 'hidden' },
    saveFill: { minHeight: 45, alignItems: 'center', justifyContent: 'center', padding: 8 },
    saveText: { ...bold, color: colors.white, fontSize: 17 },
    disabled: { opacity: 0.65 },
    modalBackdrop: { flex: 1, backgroundColor: colors.overlay, padding: 18, alignItems: 'center', justifyContent: 'center' },
    modalCard: { width: '100%', maxWidth: 380, padding: 16, borderRadius: 14, backgroundColor: tc.surface },
    option: { minHeight: 43, justifyContent: 'center', borderTopWidth: 1, borderColor: tc.border, paddingVertical: 7 },
  });
};
