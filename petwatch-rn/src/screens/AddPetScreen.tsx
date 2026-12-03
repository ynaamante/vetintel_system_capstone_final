import AppHeader from '../components/AppHeader';
import { roundedScreenPanel } from '../components/HeaderSurface';
import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView, KeyboardAvoidingView, Platform, ActivityIndicator, Image, Alert, Linking } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import Toast from 'react-native-toast-message';
import { useTheme } from '../context/ThemeContext';
import { colors, spacing } from '../theme/colors';
import { useAuth } from '../context/AuthContext';
import { petsApi } from '../services/api';
import { savePetPhoto } from '../services/petPhoto';

const SPECIES = ['dog', 'cat', 'bird', 'rabbit', 'hamster', 'other'];

export default function AddPetScreen({ navigation }: any) {
  const { colors: tc, isDark } = useTheme();
  const { token, needsFirstPet, completeFirstPet } = useAuth();
  const [saving, setSaving] = useState(false);
  const [photoUri, setPhotoUri] = useState('');
  const [photoData, setPhotoData] = useState('');
  const [form, setForm] = useState({ name: '', species: 'dog', breed: '', age: '', weight: '', color: '' });
  const s = styles(tc, isDark);
  const set = (k: string, v: string) => setForm(p => ({ ...p, [k]: v }));
  const leave = () => {
    if (needsFirstPet) { completeFirstPet(); navigation.navigate('Main'); }
    else navigation.goBack();
  };

  const choosePhoto = async () => {
    if (saving) return;
    try {
      if (Platform.OS !== 'web') {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          Alert.alert('Photo access needed', 'Allow photo access to choose a picture for your pet.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Open settings', onPress: () => { void Linking.openSettings(); } },
          ]);
          return;
        }
      }
      const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 1 });
      if (picked.canceled || !picked.assets?.[0]) return;
      const asset = picked.assets[0];
      const resize = Math.max(asset.width, asset.height) > 640 ? [{ resize: asset.width >= asset.height ? { width: 640 } : { height: 640 } }] : [];
      const image = await ImageManipulator.manipulateAsync(asset.uri, resize, { compress: 0.65, format: ImageManipulator.SaveFormat.JPEG, base64: true });
      if (!image.base64) throw new Error('Unable to read this photo. Please choose another image.');
      setPhotoUri(image.uri);
      setPhotoData(`data:image/jpeg;base64,${image.base64}`);
    } catch (failure: any) {
      Toast.show({ type: 'error', text1: 'Could not select photo', text2: failure.message || 'Please try another photo.' });
    }
  };

  const save = async () => {
    if (saving) return;
    if (!form.name || !form.breed) { Toast.show({ type: 'error', text1: 'Please fill in name and breed' }); return; }
    if (!token) return;
    setSaving(true);
    try {
      const createdPet = await petsApi.create(form, token);
      let photoUploadError = '';
      if (photoData) {
        try {
          if (!createdPet?.id) throw new Error('The pet was created, but its photo could not be linked.');
          await savePetPhoto(String(createdPet.id), false, photoData, token);
        } catch (failure: any) {
          photoUploadError = failure.message || 'The pet was added, but its photo could not be uploaded.';
        }
      }
      Toast.show({ type: photoUploadError ? 'info' : 'success', text1: `${form.name} has been added!`, ...(photoUploadError ? { text2: photoUploadError } : {}) });
      if (needsFirstPet) completeFirstPet();
      navigation.navigate('Main', { screen: 'Home', params: { refresh: Date.now() } });
    } catch (error: any) { Toast.show({ type: 'error', text1: 'Could not add pet', text2: error.message }); }
    finally { setSaving(false); }
  };

  return (
    <SafeAreaView style={s.safe}>
      <AppHeader title={needsFirstPet ? "Add Your First Pet" : "Add New Pet"} onBack={leave} backDisabled={saving} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={s.panel}>
        <ScrollView contentContainerStyle={s.container} keyboardShouldPersistTaps="handled">
          <View style={s.iconSection}>
            <View style={s.photoRow}>
              <Ionicons name="paw" size={38} color={isDark ? '#3D8B81' : '#B8E9E0'} />
              <TouchableOpacity accessibilityRole="button" accessibilityLabel={photoUri ? 'Change pet photo' : 'Choose pet photo'} disabled={saving} onPress={choosePhoto} style={s.petIcon}>
                {photoUri ? <Image source={{ uri: photoUri }} style={s.photoPreview} /> : <Ionicons name="camera-outline" size={54} color={colors.primary} />}
                {!photoUri && <View style={s.cameraPlus}><Ionicons name="add" size={25} color={colors.primary} /></View>}
              </TouchableOpacity>
              <Ionicons name="paw" size={38} color={isDark ? '#3D8B81' : '#B8E9E0'} />
            </View>
            <Text style={s.photoTitle}>Add Pet Photo</Text>
            <Text style={s.iconHint}>Tap to upload a photo (optional)</Text>
          </View>
          <View style={s.card}>
            <View style={s.sectionHeader}><Text style={s.sectionTitle}>Basic Information</Text></View>
            <Text style={s.label}>Pet Name *</Text>
            <TextInput style={s.input} value={form.name} onChangeText={v => set('name', v)} placeholder="e.g. Buddy" placeholderTextColor={tc.textMuted} />
            <Text style={s.label}>Species *</Text>
            <View style={s.speciesGrid}>
              {SPECIES.map(sp => (
                <TouchableOpacity key={sp} style={[s.speciesBtn, form.species === sp && s.speciesBtnActive]} onPress={() => set('species', sp)}>
                  <Text style={[s.speciesBtnText, form.species === sp && s.speciesBtnTextActive]}>{sp}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <Text style={s.label}>Breed *</Text>
            <TextInput style={s.input} value={form.breed} onChangeText={v => set('breed', v)} placeholder="e.g. Golden Retriever" placeholderTextColor={tc.textMuted} />
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <View style={{ flex: 1 }}><Text style={s.label}>Age (years)</Text><TextInput style={s.input} value={form.age} onChangeText={v => set('age', v)} keyboardType="numeric" placeholder="e.g. 3" placeholderTextColor={tc.textMuted} /></View>
              <View style={{ flex: 1 }}><Text style={s.label}>Weight (kg)</Text><TextInput style={s.input} value={form.weight} onChangeText={v => set('weight', v)} keyboardType="numeric" placeholder="e.g. 30" placeholderTextColor={tc.textMuted} /></View>
            </View>
            <Text style={s.label}>Color</Text>
            <TextInput style={s.input} value={form.color} onChangeText={v => set('color', v)} placeholder="e.g. Golden" placeholderTextColor={tc.textMuted} />
          </View>
          <TouchableOpacity style={s.btn} disabled={saving} onPress={save}>{saving ? <ActivityIndicator color={colors.white} /> : <Text style={s.btnText}>Add Pet</Text>}</TouchableOpacity>
          <TouchableOpacity disabled={saving} style={s.cancelBtn} onPress={leave}><Text style={s.cancelText}>{needsFirstPet ? 'Skip for now' : 'Cancel'}</Text></TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = (tc: any, isDark: boolean) => StyleSheet.create({
  safe: { flex: 1, backgroundColor: tc.background },
  panel: { ...roundedScreenPanel, backgroundColor: tc.background },
  nav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.md, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: tc.border },
  backBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  navTitle: { fontSize: 17, fontWeight: '600', color: tc.text },
  container: { paddingHorizontal: spacing.md, paddingTop: spacing.md, paddingBottom: 32 },
  iconSection: { alignItems: 'center', marginTop: 4, marginBottom: 28 },
  photoRow: { width: '82%', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
  petIcon: { width: 142, height: 142, borderRadius: 71, backgroundColor: isDark ? colors.primarySoftDark : colors.primarySoft, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: isDark ? '#73908D' : '#496366', borderStyle: 'dashed' },
  cameraPlus: { position: 'absolute', right: 28, bottom: 24, backgroundColor: isDark ? tc.surface : '#D8F6F2', borderRadius: 14 },
  photoPreview: { width: '100%', height: '100%', borderRadius: 71 },
  photoTitle: { color: colors.primary, fontSize: 18, fontWeight: '700', marginBottom: 4 },
  iconHint: { fontSize: 14, color: tc.textMuted },
  card: { backgroundColor: tc.surface, borderRadius: 22, padding: 18, marginBottom: 22, borderWidth: 1, borderColor: isDark ? tc.border : '#E6EEEE', shadowColor: '#174B48', shadowOffset: { width: 0, height: 3 }, shadowOpacity: isDark ? 0 : 0.08, shadowRadius: 8, elevation: isDark ? 0 : 2 },
  sectionHeader: { backgroundColor: isDark ? colors.primarySoftDark : '#DDF7F2', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 9, marginBottom: 14 },
  sectionTitle: { fontSize: 18, fontWeight: '700', color: tc.text },
  label: { fontSize: 15, fontWeight: '600', color: tc.text, marginBottom: 6, marginTop: 5 },
  input: { minHeight: 48, borderWidth: 1, borderColor: isDark ? tc.border : '#D4DDE0', borderRadius: 15, paddingHorizontal: 14, paddingVertical: 10, fontSize: 15, color: tc.text, backgroundColor: tc.inputBg, marginBottom: 10 },
  speciesGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 },
  speciesBtn: { width: '31.5%', minHeight: 46, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: isDark ? tc.border : '#D4DDE0', borderRadius: 14, paddingHorizontal: 6, paddingVertical: 8 },
  speciesBtnActive: { borderWidth: 1.5, borderColor: colors.primary, backgroundColor: isDark ? colors.primarySoftDark : colors.primarySoft },
  speciesBtnText: { fontSize: 15, color: tc.text, textTransform: 'capitalize', fontWeight: '500' },
  speciesBtnTextActive: { color: colors.primary, fontWeight: '700' },
  btn: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary, borderRadius: 16, minHeight: 58, paddingVertical: 14, marginBottom: 10 },
  btnText: { color: colors.white, fontSize: 18, fontWeight: '700' },
  cancelBtn: { alignItems: 'center', justifyContent: 'center', minHeight: 52, borderWidth: 1.5, borderColor: colors.primary, borderRadius: 16, paddingVertical: 12 },
  cancelText: { fontSize: 17, fontWeight: '600', color: colors.primary },
});
