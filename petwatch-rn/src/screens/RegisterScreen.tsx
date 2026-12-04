import React, { useState } from 'react';
import { colors } from '../theme/colors';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView, Modal } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { authApi } from '../services/api';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import PetLayaAuthLayout from '../components/PetLayaAuthLayout';
import GoogleAuthButton from '../components/GoogleAuthButton';
import PetLayaAuthButton from '../components/PetLayaAuthButton';
import { chooseGoogleAccount } from '../services/googleSignIn';

// Summaries of the policies already published on the VetIntel landing page.
const policies = {
  terms: { title: 'Terms of Service', text: 'By accessing or using VetIntel, users agree to comply with its Terms of Service.\n\nPet owners are responsible for providing accurate information and maintaining the security of their accounts.\n\nVetIntel provides technology and data-management services and does not replace professional veterinary judgment.\n\nAppropriately anonymized and aggregated health indicators may be used for disease monitoring, analytics, and veterinary intelligence.\n\nUsers must not attempt to access unauthorized information, interfere with the platform, misuse another user’s account, or compromise system security.\n\nVetIntel aims to maintain reliable services but cannot guarantee uninterrupted availability. Features, policies, and services may be updated when necessary.' },
  privacy: { title: 'Privacy Policy', text: 'VetIntel collects account, clinic, pet, appointment, medical and health, communication, and system activity information.\n\nThis information supports veterinary care, clinic operations, and platform services.\n\nVetIntel separates private clinic records from shared veterinary intelligence. Personally identifiable owner information is not shared as part of the intelligence layer.' },
};
function Field({ label, optional, value, onChangeText, icon, placeholder, secure, loading, keyboard, styles: s }: any) {
  const [visible, setVisible] = useState(false);
  const { colors: tc } = useTheme();
  return <View style={s.field}>
    <Text style={s.label}>{label}{optional ? <Text style={s.optional}> (Optional)</Text> : <Text style={s.required}> *</Text>}</Text>
    <View style={s.inputRow}>
      <Ionicons name={icon} size={18} color={tc.textMuted} />
      <TextInput accessibilityLabel={label} style={s.input} value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={tc.textMuted}
        autoCapitalize={label === 'Full Name' ? 'words' : 'none'} keyboardType={keyboard || 'default'} secureTextEntry={secure && !visible} editable={!loading}
        autoComplete={secure ? 'new-password' : label === 'Email' ? 'email' : label === 'Full Name' ? 'name' : 'tel'} />
      {secure && <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`}
        onPress={() => setVisible(current => !current)} style={s.eye}><Ionicons name={visible ? 'eye-off-outline' : 'eye-outline'} size={19} color={tc.textMuted} /></TouchableOpacity>}
    </View>
  </View>;
}
export default function RegisterScreen({ navigation }: any) {
  const { isDark } = useTheme();
  const { loginWithGoogle } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState('');
  const [policy, setPolicy] = useState<'terms' | 'privacy' | null>(null);
  const s = styles(isDark);
  const busy = loading || googleLoading;
  const handleRegister = async () => {
    if (busy) return;
    setError('');
    if (!name.trim() || !email.trim() || !password) return setError('Please fill in all required fields.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError('Please enter a valid email address.');
    if (password.length < 8 || password.length > 72) return setError('Use a password with 8–72 characters.');
    if (password !== confirmPassword) return setError('Passwords do not match.');
    if (!accepted) return setError('Please agree to the Terms of Service and Privacy Policy.');
    setLoading(true);
    try {
      const result = await authApi.register(name, email, password, { phone: phone.trim(), accepted_terms: accepted });
      navigation.navigate('VerifyEmail', { email: result.email || email.trim().toLowerCase(), emailSent: result.email_sent,
        retryAfter: result.retry_after || 0, resendAvailableAt: Date.now() + (result.retry_after || 0) * 1000 });
    } catch (failure: any) { setError(failure.message || 'Could not create your account. Please try again.'); }
    finally { setLoading(false); }
  };
  const handleGoogleLogin = async () => {
    if (busy) return;
    setError('');
    setGoogleLoading(true);
    try {
      const idToken = await chooseGoogleAccount(email);
      if (idToken) await loginWithGoogle(idToken, '');
    } catch (failure: any) {
      if (failure.code === 'GOOGLE_LINK_PASSWORD_REQUIRED' && failure.email) {
        navigation.navigate('Login', { email: failure.email, googleLinkRequired: true });
      } else {
        setError(failure.message || 'Google sign-in failed. Please try again.');
      }
    } finally {
      setGoogleLoading(false);
    }
  };
  return <PetLayaAuthLayout compact>
    <Text accessibilityRole="header" style={s.title}>Create Account</Text><Text style={s.subtitle}>Join to manage your pet’s health records, appointments, and care.</Text>
    <Field label="Full Name" value={name} onChangeText={setName} icon="person-outline" placeholder="Enter your full name" loading={busy} styles={s} />
    <Field label="Email" value={email} onChangeText={setEmail} icon="mail-outline" placeholder="Enter your email" keyboard="email-address" loading={busy} styles={s} />
    <Text style={s.emailHint}>Use the email your clinic has on file. Verify it to see your pets and their records.</Text>
    <Field label="Phone Number" optional value={phone} onChangeText={setPhone} icon="call-outline" placeholder="09XX XXX XXXX" keyboard="phone-pad" loading={busy} styles={s} />
    <Field label="Password" value={password} onChangeText={setPassword} icon="lock-closed-outline" placeholder="Enter your password" secure loading={busy} styles={s} />
    <Field label="Confirm Password" value={confirmPassword} onChangeText={setConfirmPassword} icon="lock-closed-outline" placeholder="Re-enter your password" secure loading={busy} styles={s} />
    <View style={s.consent}>
      <TouchableOpacity accessibilityRole="checkbox" accessibilityState={{ checked: accepted, disabled: busy }} accessibilityLabel="Agree to Terms of Service and Privacy Policy"
        disabled={busy} onPress={() => { setAccepted(value => !value); setError(''); }} style={s.checkbox}><Ionicons name={accepted ? 'checkbox' : 'square-outline'} size={23} color={isDark ? colors.chart2 : colors.primary} /></TouchableOpacity>
      <Text style={s.consentText}>By creating an account, you agree to the <Text accessibilityRole="link" style={s.link} onPress={() => setPolicy('terms')}>Terms of Service</Text> and{' '}<Text accessibilityRole="link" style={s.link} onPress={() => setPolicy('privacy')}>Privacy Policy.</Text></Text>
    </View>
    {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
    <PetLayaAuthButton label="Create Account" loading={loading} disabled={busy} onPress={handleRegister} compact />
    <GoogleAuthButton loading={googleLoading} disabled={busy} onPress={handleGoogleLogin} compact />
    <Text style={s.footer}>Already have an account? <Text style={s.link} accessibilityRole="link" onPress={() => !busy && navigation.navigate('Login')}>Sign In</Text></Text>
    <Modal visible={!!policy} transparent animationType="fade" onRequestClose={() => setPolicy(null)}><View style={s.overlay}><View style={s.policyCard}>
      <Text accessibilityRole="header" style={s.title}>{policy ? policies[policy].title : ''}</Text><ScrollView><Text style={s.policyText}>{policy ? policies[policy].text : ''}</Text></ScrollView>
      <TouchableOpacity accessibilityRole="button" onPress={() => setPolicy(null)} style={s.close}><Text style={s.link}>Close</Text></TouchableOpacity>
    </View></View></Modal>
  </PetLayaAuthLayout>;
}
const styles = (dark: boolean) => StyleSheet.create({
  title: { color: dark ? colors.dark.text : colors.ink, fontSize: 26, fontWeight: '800', marginBottom: 3 }, subtitle: { color: dark ? colors.dark.textMuted : colors.textMuted, fontSize: 13, marginBottom: 9 },
  field: { marginBottom: 6 }, label: { color: dark ? colors.dark.text : colors.ink, fontSize: 13, fontWeight: '600', marginBottom: 3 }, required: { color: colors.danger }, optional: { fontWeight: '400' },
  emailHint: { color: dark ? colors.dark.textMuted : colors.textMuted, fontSize: 12, lineHeight: 15, marginBottom: 6 },
  inputRow: { minHeight: 36, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 11, borderColor: dark ? colors.dark.border : colors.inputBorder, borderWidth: 1, borderRadius: 8, backgroundColor: dark ? colors.dark.inputBg : colors.light.inputBg },
  input: { flex: 1, minWidth: 0, minHeight: 34, paddingVertical: 5, paddingHorizontal: 8, fontSize: 14, color: dark ? colors.dark.text : colors.text }, eye: { padding: 6 },
  consent: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 8 }, checkbox: { padding: 4, marginLeft: -3, marginRight: 8 }, consentText: { flex: 1, fontSize: 12, lineHeight: 16, paddingTop: 3, color: dark ? colors.dark.textSecondary : colors.text },
  link: { color: dark ? colors.chart2 : colors.primary, fontWeight: '700' },
  footer: { textAlign: 'center', fontSize: 13, marginTop: 9, color: dark ? colors.dark.textMuted : colors.textMuted }, error: { color: dark ? colors.dangerTextDark : colors.dangerText, fontSize: 13, lineHeight: 19, marginBottom: 12 },
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 22, backgroundColor: colors.overlay }, policyCard: { width: '100%', maxWidth: 480, maxHeight: '80%', backgroundColor: dark ? colors.dark.surface : colors.white, padding: 24, borderRadius: 18 }, policyText: { color: dark ? colors.dark.textSecondary : colors.text, fontSize: 14, lineHeight: 22, marginVertical: 16 }, close: { alignSelf: 'flex-end', padding: 12 },
});
