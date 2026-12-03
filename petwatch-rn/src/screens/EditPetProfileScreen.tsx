import AppHeader from '../components/AppHeader';
import { roundedScreenPanel } from '../components/HeaderSurface';
import React, { useCallback, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView, StyleSheet, Image, ActivityIndicator, Alert, Linking, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import Toast from 'react-native-toast-message';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { ownerCareApi, petsApi } from '../services/api';
import { savePetPhoto } from '../services/petPhoto';
import { colors } from '../theme/colors';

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
  const s = styles(tc, isDark);

  useFocusEffect(useCallback(() => {
    if (!clinicPet || !token) return;
    let active = true;
    ownerCareApi.overview(token).then(data => {
      const latestPet = data.clinicPets?.find((item: any) => String(item.id) === String(petId));
      if (!active || !latestPet) return;
      setPet(latestPet);
      setDraft(petDraft(latestPet));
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
    if (!token || saving) return;
    if (!draft.name.trim()) { setError('Enter your pet’s name.'); return; }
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

  const field = (key: 'name' | 'species' | 'breed' | 'birth_date' | 'age' | 'weight' | 'color', label: string, placeholder = label, keyboardType: any = 'default', half = false, maxLength = 120) => (
    <View style={[s.field, half && s.fieldHalf]}><Text style={s.label}>{label}</Text><TextInput accessibilityLabel={label} editable={!saving} value={draft[key]} onChangeText={value => setDraft(current => ({ ...current, [key]: value }))} keyboardType={keyboardType} maxLength={maxLength} placeholder={placeholder} placeholderTextColor={tc.textMuted} style={s.input} /></View>
  );
  return <SafeAreaView style={s.safe} edges={['top', 'left', 'right']}>
    <AppHeader title="Edit Pet Profile" subtitle={`Update ${pet.name || 'your pet'}’s information`} onBack={() => navigation.goBack()} showActions={false} />
    <ScrollView style={s.panel} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
      {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
      <View style={s.photoCard}>{photo ? <Image source={{ uri: photo }} style={s.photo} /> : <View style={s.photo}><Ionicons name="paw-outline" size={35} color={colors.primary} /></View>}<View style={{ flex: 1 }}><Text style={s.petName}>{pet.name || 'Your pet'}</Text><Text style={s.photoHint}>Update your pet’s profile photo.</Text><TouchableOpacity disabled={uploading} onPress={changePhoto} style={s.photoButton}>{uploading ? <ActivityIndicator size="small" color={colors.primary} /> : <Text style={s.photoButtonText}>Change Photo</Text>}</TouchableOpacity></View></View>
      {field('name', 'Pet Name *')}
      <View style={s.fieldsRow}>{field('breed', 'Breed', 'Breed', 'default', true)}{clinicPet ? field('birth_date', 'Date of Birth', 'YYYY-MM-DD', 'default', true) : field('age', 'Age (years)', 'Not recorded', 'decimal-pad', true)}</View>
      <View style={s.fieldsRow}>{field('weight', 'Weight (kg)', 'Not recorded', 'decimal-pad', true)}{field('color', 'Color', 'Not recorded', 'default', true)}</View>
      {clinicPet && <View style={s.fieldsRow}>{field('species', 'Species', 'Species', 'default', true, 80)}{field('age', 'Age (years)', 'Age', 'decimal-pad', true, 40)}</View>}
      {clinicPet && <><Text style={s.label}>Sex</Text><View style={s.sexRow}>{['male', 'female', 'unknown'].map(value => <TouchableOpacity key={value} disabled={saving} onPress={() => setDraft(current => ({ ...current, sex: value }))} style={[s.sexChoice, draft.sex === value && s.sexChoiceActive]}><Text style={[s.sexText, draft.sex === value && s.sexTextActive]}>{value.charAt(0).toUpperCase() + value.slice(1)}</Text></TouchableOpacity>)}</View></>}
    </ScrollView>
    <View style={s.footer}><TouchableOpacity disabled={saving} onPress={save} style={[s.saveButton, saving && { opacity: 0.65 }]}>{saving ? <ActivityIndicator color={colors.white} /> : <Text style={s.saveText}>Save Changes</Text>}</TouchableOpacity></View>
  </SafeAreaView>;
}

const styles = (tc: any, dark: boolean) => StyleSheet.create({
  safe: { flex: 1, backgroundColor: tc.background }, panel: { ...roundedScreenPanel, backgroundColor: tc.background }, content: { paddingHorizontal: 18, paddingTop: 22, paddingBottom: 18 }, error: { color: colors.danger, fontSize: 14, marginBottom: 12 },
  photoCard: { minHeight: 128, flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: dark ? tc.surface : '#D8F6F2', borderRadius: 15, padding: 12, marginBottom: 18 }, photo: { width: 96, height: 96, borderRadius: 14, backgroundColor: dark ? tc.background : colors.white, alignItems: 'center', justifyContent: 'center' }, petName: { color: tc.text, fontSize: 21, fontWeight: '800' }, photoHint: { color: tc.textSecondary, fontSize: 13, marginTop: 3 }, photoButton: { minWidth: 115, minHeight: 34, alignSelf: 'flex-start', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.primary, borderRadius: 18, paddingHorizontal: 13, marginTop: 8 }, photoButtonText: { color: colors.primary, fontSize: 13, fontWeight: '700' },
  field: { minWidth: 0, marginBottom: 13 }, fieldHalf: { flex: 1 }, fieldsRow: { flexDirection: 'row', gap: 12 }, label: { color: tc.text, fontSize: 15, fontWeight: '700', marginBottom: 6 }, input: { minHeight: 48, borderWidth: 1, borderColor: dark ? tc.border : '#A8D1CC', borderRadius: 11, paddingHorizontal: 13, paddingVertical: 9, backgroundColor: dark ? tc.surface : '#F6FBFA', color: tc.text, fontSize: 15 }, notesInput: { minHeight: 82 }, sexRow: { flexDirection: 'row', gap: 9, marginTop: 8, marginBottom: 12 }, sexChoice: { flex: 1, minHeight: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: dark ? tc.surface : '#D8F6F2' }, sexChoiceActive: { backgroundColor: colors.primary }, sexText: { color: tc.text, fontSize: 15, fontWeight: '600' }, sexTextActive: { color: colors.white, fontWeight: '700' }, clinicDetails: { borderWidth: 1, borderColor: dark ? tc.border : '#B9DFDB', borderRadius: 13, backgroundColor: dark ? tc.surface : '#E9F8F5', padding: 13, marginTop: 9, marginBottom: 8 }, clinicDetailsTitle: { color: tc.text, fontSize: 15, fontWeight: '800', marginBottom: 7 }, clinicNote: { color: tc.textSecondary, fontSize: 13, lineHeight: 19 }, alertRow: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: tc.border, paddingTop: 7, marginTop: 5 }, alertList: { marginTop: 6 }, footer: { paddingHorizontal: 18, paddingTop: 10, paddingBottom: 12, backgroundColor: tc.background }, saveButton: { minHeight: 52, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: colors.primary }, saveText: { color: colors.white, fontSize: 17, fontWeight: '700' },
});
