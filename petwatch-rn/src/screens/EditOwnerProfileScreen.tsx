import AppHeader from '../components/AppHeader';
import { roundedScreenPanel } from '../components/HeaderSurface';
import React, { useState } from 'react';
import { Alert, Image, Linking, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import Toast from 'react-native-toast-message';
import { useTheme } from '../context/ThemeContext';
import { colors, radius, spacing } from '../theme/colors';

type ProfileForm = {
  name: string; email: string; phone: string; alternatePhone: string; houseUnit: string;
  street: string; barangay: string; city: string; province: string; postalCode: string;
  preferredContactMethod: string;
};

const emptyProfile: ProfileForm = {
  name: '', email: '', phone: '', alternatePhone: '', houseUnit: '', street: '', barangay: '',
  city: '', province: '', postalCode: '', preferredContactMethod: 'Email',
};

export default function EditOwnerProfileScreen({ navigation, route }: any) {
  const { colors: tc, isDark } = useTheme();
  const [form, setForm] = useState<ProfileForm>({ ...emptyProfile, ...route.params?.profile });
  const [photoUri, setPhotoUri] = useState(route.params?.profile?.photoUri || '');
  const s = styles(tc, isDark);
  const update = (field: keyof ProfileForm, value: string) => setForm(current => ({ ...current, [field]: value }));
  const field = (key: keyof ProfileForm, label: string, placeholder: string, required = false, keyboardType: any = 'default') => (
    <View style={s.field} key={key}>
      <Text style={s.label}>{label}{required && <Text style={s.required}> *</Text>}</Text>
      <TextInput
        style={s.input}
        value={form[key]}
        onChangeText={value => update(key, value)}
        placeholder={placeholder}
        placeholderTextColor={tc.textMuted}
        keyboardType={keyboardType}
        autoCapitalize={key === 'email' ? 'none' : 'sentences'}
      />
    </View>
  );
  const save = () => {
    Toast.show({ type: 'success', text1: 'Profile updated!' });
    navigation.navigate('Main', { screen: 'Profile', params: { updatedProfile: { ...form, photoUri } } });
  };
  const changePhoto = async () => {
    try {
      if (Platform.OS !== 'web') {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          Alert.alert('Photo access needed', 'Allow photo access to choose a profile picture.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Open settings', onPress: () => { void Linking.openSettings(); } },
          ]);
          return;
        }
      }
      const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.9 });
      if (!picked.canceled && picked.assets?.[0]) {
        const asset = picked.assets[0];
        if (asset.fileSize && asset.fileSize > 5 * 1024 * 1024) {
          Toast.show({ type: 'error', text1: 'Photo is too large', text2: 'Choose an image smaller than 5 MB.' });
          return;
        }
        setPhotoUri(asset.uri);
      }
    } catch (failure: any) {
      Toast.show({ type: 'error', text1: 'Could not select photo', text2: failure.message || 'Please try another photo.' });
    }
  };

  return (
    <SafeAreaView style={s.safe} edges={['top', 'left', 'right']}>
      <AppHeader title="Edit Profile" subtitle="Update your personal and contact details." />
      <View style={s.panel}>
        <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          <View style={s.photoCard}>
            <View style={s.photoAvatarWrap}>
              <View style={s.photoAvatar}>{photoUri ? <Image source={{ uri: photoUri }} style={s.photoImage} /> : <Ionicons name="person" size={54} color={isDark ? '#76BEB3' : '#78CDBE'} />}</View>
              <View style={s.photoCameraBadge}><Ionicons name="camera" size={15} color={colors.white} /></View>
            </View>
            <View style={s.photoDivider} />
            <View style={s.photoDetails}>
              <Text style={s.photoTitle}>Profile Photo</Text>
              <Text style={s.photoHint}>JPG or PNG · Max size: 5 MB</Text>
              <TouchableOpacity onPress={changePhoto} style={s.changePhotoButton}>
                <Ionicons name="image-outline" size={18} color={colors.deepForest} />
                <Text style={s.changePhotoText}>Change Photo</Text>
              </TouchableOpacity>
            </View>
          </View>
          <View style={s.card}>
            <Text style={s.cardTitle}>Personal Information</Text>
            {field('name', 'Full Name', 'Enter your full name', true)}
            {field('houseUnit', 'House / Unit Number', 'Enter house or unit number')}
            {field('street', 'Street', 'Enter street')}
            {field('barangay', 'Barangay', 'Enter barangay')}
            {field('city', 'City / Municipality', 'Enter city or municipality', true)}
            {field('province', 'Province / Region', 'Enter province or region', true)}
            {field('postalCode', 'Postal Code', 'Enter postal code', true, 'number-pad')}
          </View>
          <View style={s.card}>
            <Text style={s.cardTitle}>Contact Information</Text>
            {field('phone', 'Primary Mobile Number', 'Enter mobile number', true, 'phone-pad')}
            {field('alternatePhone', 'Alternate Contact Number', 'Enter alternate number', false, 'phone-pad')}
            {field('email', 'Email Address', 'Enter email address', true, 'email-address')}
            {field('preferredContactMethod', 'Preferred Contact Method', 'Email, phone, or SMS', true)}
          </View>
        </ScrollView>
        <View style={s.footer}>
          <TouchableOpacity style={s.cancelButton} onPress={() => navigation.goBack()}><Text style={s.cancelText}>Cancel</Text></TouchableOpacity>
          <TouchableOpacity style={s.saveButton} onPress={save}><Text style={s.saveText}>Save Changes</Text></TouchableOpacity>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = (tc: any, isDark: boolean) => StyleSheet.create({
  safe: { flex: 1, backgroundColor: tc.background },
  panel: { ...roundedScreenPanel, flex: 1, backgroundColor: isDark ? tc.background : colors.white },
  content: { paddingHorizontal: spacing.md, paddingTop: 14, paddingBottom: 18, gap: 14 },
  card: { backgroundColor: tc.surface, borderRadius: 20, borderWidth: 1, borderColor: isDark ? tc.border : '#DDF0ED', padding: 14 },
  photoCard: { minHeight: 132, flexDirection: 'row', alignItems: 'center', backgroundColor: tc.surface, borderRadius: 20, borderWidth: 1, borderColor: isDark ? tc.border : '#DDF0ED', padding: 16, gap: 14 },
  photoAvatarWrap: { position: 'relative' },
  photoAvatar: { width: 100, height: 100, borderRadius: 50, backgroundColor: isDark ? colors.primarySoftDark : '#DDF7F2', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  photoCameraBadge: { position: 'absolute', right: -2, bottom: 1, width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 16, backgroundColor: colors.primary, borderWidth: 2, borderColor: tc.surface },
  photoImage: { width: '100%', height: '100%', borderRadius: 50 },
  photoDivider: { width: 1, height: 92, backgroundColor: isDark ? tc.border : '#D4E9E6' },
  photoDetails: { flex: 1, alignItems: 'flex-start' },
  photoTitle: { fontSize: 16, fontWeight: '700', color: tc.text, marginBottom: 3 },
  photoHint: { fontSize: 13, lineHeight: 18, color: tc.textMuted, marginBottom: 10 },
  changePhotoButton: { minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1.3, borderColor: colors.primary, borderRadius: 12, backgroundColor: isDark ? tc.background : colors.primarySoft, paddingHorizontal: 12, paddingVertical: 7 },
  changePhotoText: { fontSize: 14, fontWeight: '700', color: colors.deepForest },
  cardTitle: { backgroundColor: isDark ? colors.primarySoftDark : '#DDF7F2', color: isDark ? tc.text : colors.deepForest, borderRadius: 13, paddingHorizontal: 12, paddingVertical: 9, fontSize: 19, fontWeight: '700', marginBottom: 10, overflow: 'hidden' },
  field: { marginBottom: 2 },
  label: { fontSize: 14, lineHeight: 19, fontWeight: '600', color: tc.text, marginBottom: 5, marginLeft: 3 },
  required: { color: colors.danger },
  input: { borderWidth: 1, borderColor: isDark ? tc.border : '#BAC8CC', borderRadius: 13, paddingHorizontal: 13, paddingVertical: 11, minHeight: 46, fontSize: 15, color: tc.text, backgroundColor: tc.inputBg, marginBottom: 8 },
  footer: { flexDirection: 'row', gap: 10, paddingHorizontal: spacing.md, paddingTop: 8, paddingBottom: 12, backgroundColor: tc.surface },
  cancelButton: { flex: 1, minHeight: 50, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: colors.primary, borderRadius: 14, backgroundColor: isDark ? tc.background : colors.primarySoft },
  cancelText: { color: colors.primary, fontSize: 16, fontWeight: '700' },
  saveButton: { flex: 1, minHeight: 50, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: colors.primary },
  saveText: { color: colors.white, fontSize: 16, fontWeight: '700' },
});
