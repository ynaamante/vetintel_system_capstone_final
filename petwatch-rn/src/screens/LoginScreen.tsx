import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Toast from 'react-native-toast-message';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { colors, radius } from '../theme/colors';
import { chooseGoogleAccount } from '../services/googleSignIn';
import PetLayaAuthLayout from '../components/PetLayaAuthLayout';
import GoogleAuthButton from '../components/GoogleAuthButton';
import PetLayaAuthButton from '../components/PetLayaAuthButton';


export default function LoginScreen({ navigation, route }: any) {
  const { login, loginWithGoogle, error: sessionError } = useAuth();
  const { colors: tc, isDark } = useTheme();
  const [email, setEmail] = useState(route?.params?.email || '');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [googleError, setGoogleError] = useState(route?.params?.googleLinkRequired
    ? 'Enter your PetLaya password, then tap Continue with Google to link your account.'
    : '');
  const [showPwd, setShowPwd] = useState(false);
  const [focusedField, setFocusedField] = useState<'email' | 'password' | null>(null);
  const s = styles(tc, isDark);
  const busy = loading || googleLoading;

  const handleLogin = async () => {
    if (busy) return;
    if (!email || !password) {
      Toast.show({
        type: 'error',
        text1: 'Please enter email and password',
      });
      return;
    }
    setLoading(true);
    try {
      await login(email, password);
      Toast.show({ type: 'success', text1: 'Welcome back!' });
    } catch (err: any) {
      if (err.code === 'EMAIL_VERIFICATION_REQUIRED') {
        navigation.navigate('VerifyEmail', { email: err.email || email.trim(), emailSent: false, retryAfter: 0 });
        return;
      }
      Toast.show({
        type: 'error',
        text1: 'Login failed',
        text2: err.message || 'Please check your credentials',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    if (busy) return;
    setGoogleLoading(true);
    setGoogleError('');
    try {
      const idToken = await chooseGoogleAccount(email);
      if (idToken) await loginWithGoogle(idToken, password);
    } catch (error: any) {
      if (error.code === 'GOOGLE_LINK_PASSWORD_REQUIRED' && error.email) setEmail(error.email);
      setGoogleError(error.message || 'Google sign-in failed. Please try again.');
    } finally {
      setGoogleLoading(false);
    }
  };

  return (
    <PetLayaAuthLayout>
      <Text accessibilityRole="header" style={s.title}>Welcome Back</Text>
      <Text style={s.sub}>Sign in to access your pet’s health records, appointments, and more.</Text>
      {!!sessionError && (
        <View style={s.alert}>
          <Ionicons name="information-circle-outline" size={18} color={s.alertText.color} />
          <Text accessibilityRole="alert" style={s.alertText}>{sessionError}</Text>
        </View>
      )}
      <Text style={s.label}>Email</Text>
      <View style={[s.inputRow, focusedField === 'email' && s.inputRowFocused]}>
        <Ionicons name="mail-outline" size={18} color={tc.textMuted} style={s.icon} />
        <TextInput
          style={s.input}
          placeholder="Enter your email"
          accessibilityLabel="Email"
          autoComplete="email"
          placeholderTextColor={tc.textMuted}
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
          onFocus={() => setFocusedField('email')}
          onBlur={() => setFocusedField(current => current === 'email' ? null : current)}
          editable={!busy}
        />
      </View>
      <Text style={s.label}>Password</Text>
      <View style={[s.inputRow, focusedField === 'password' && s.inputRowFocused]}>
        <Ionicons name="lock-closed-outline" size={18} color={tc.textMuted} style={s.icon} />
        <TextInput
          style={s.input}
          placeholder="Enter your password"
          placeholderTextColor={tc.textMuted}
          accessibilityLabel="Password"
          autoComplete="current-password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry={!showPwd}
          onFocus={() => setFocusedField('password')}
          onBlur={() => setFocusedField(current => current === 'password' ? null : current)}
          editable={!busy}
        />
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={showPwd ? 'Hide password' : 'Show password'} onPress={() => setShowPwd(!showPwd)} style={s.passwordToggle}>
          <Ionicons name={showPwd ? 'eye-off-outline' : 'eye-outline'} size={18} color={tc.textMuted} />
        </TouchableOpacity>
      </View>
      <TouchableOpacity accessibilityRole="button" disabled={busy} onPress={() => navigation.navigate('ForgotPassword', { email: email.trim() })} style={s.forgot}>
        <Text style={s.link}>Forgot password?</Text>
      </TouchableOpacity>
      <PetLayaAuthButton label="Sign In" loading={loading} disabled={busy} onPress={handleLogin} />
      <GoogleAuthButton loading={googleLoading} disabled={busy} onPress={handleGoogleLogin} />
      {!!googleError && <Text accessibilityRole="alert" style={s.googleError}>{googleError}</Text>}
      <View style={s.row}>
        <Text style={s.muted}>Don't have an account? </Text>
        <TouchableOpacity accessibilityRole="button" disabled={busy} onPress={() => navigation.navigate('Register')}><Text style={s.link}>Sign up</Text></TouchableOpacity>
      </View>
    </PetLayaAuthLayout>
  );
}

const styles = (tc: typeof colors.light, isDark: boolean) => StyleSheet.create({
  title: { fontSize: 27, fontWeight: '800', color: isDark ? tc.text : colors.ink, marginBottom: 4 },
  sub: { fontSize: 14, color: tc.textMuted, marginBottom: 16 },
  alert: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, marginBottom: 12, borderRadius: radius.md, backgroundColor: isDark ? colors.dark.background : colors.dangerBg },
  alertText: { flex: 1, color: isDark ? colors.dangerTextDark : colors.dangerText, fontSize: 13, lineHeight: 17 },
  label: { fontSize: 14, fontWeight: '600', color: tc.text, marginBottom: 6, marginTop: 4 },
  inputRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: isDark ? tc.border : colors.inputBorder, borderRadius: radius.md, backgroundColor: tc.inputBg, paddingHorizontal: 12, marginBottom: 10 },
  icon: { marginRight: 8 },
  inputRowFocused: { borderColor: colors.botanicalTeal },
  input: { flex: 1, height: 44, fontSize: 15, color: tc.text, outlineWidth: 0 },
  passwordToggle: { padding: 8, marginRight: -6 },
  forgot: { alignSelf: 'flex-end', paddingVertical: 9, marginBottom: 9 },
  googleError: { fontSize: 13, color: isDark ? colors.dangerTextDark : colors.dangerText, marginTop: 8 },
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', marginTop: 17 },
  muted: { fontSize: 14, color: tc.textSecondary },
  link: { fontSize: 14, color: isDark ? colors.chart2 : colors.primary, fontWeight: '600' },
});
