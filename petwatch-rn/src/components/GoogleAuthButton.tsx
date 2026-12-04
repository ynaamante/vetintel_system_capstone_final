import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useTheme } from '../context/ThemeContext';
import { colors, radius } from '../theme/colors';

type Props = { disabled?: boolean; loading: boolean; onPress: () => void; compact?: boolean };

export default function GoogleAuthButton({ disabled, loading, onPress, compact = false }: Props) {
  const { colors: tc, isDark } = useTheme();
  const s = styles(tc, isDark);
  return (
    <>
    <View style={[s.divider, compact && s.compactDivider]}>
      <View style={s.dividerLine} />
      <Text style={s.muted}>or</Text>
      <View style={s.dividerLine} />
    </View>
    <TouchableOpacity accessibilityRole="button" style={s.googleButton} disabled={disabled || loading} onPress={onPress}>
      {loading ? <ActivityIndicator color={tc.text} /> : (
        <>
          <Svg width={19} height={19} viewBox="0 0 48 48">
            <Path fill="#4285F4" d="M43.6 24.5c0-1.5-.1-2.9-.4-4.3H24v8.1h11a9.4 9.4 0 0 1-4.1 6.1l6.6 5.1c3.9-3.6 6.1-8.9 6.1-15z" />
            <Path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.9l-6.6-5.1a12.3 12.3 0 0 1-18.3-6.4l-6.8 5.2A20 20 0 0 0 24 44z" />
            <Path fill="#FBBC05" d="M12.6 27.6a12 12 0 0 1 0-7.2l-6.8-5.2a20 20 0 0 0 0 17.6l6.8-5.2z" />
            <Path fill="#EA4335" d="M24 12a11 11 0 0 1 7.7 3l5.8-5.8A19 19 0 0 0 24 4 20 20 0 0 0 5.8 15.2l6.8 5.2A12 12 0 0 1 24 12z" />
          </Svg>
          <Text style={s.googleText}>Continue with Google</Text>
        </>
      )}
    </TouchableOpacity>
    </>
  );
}

const styles = (tc: typeof colors.light, isDark: boolean) => StyleSheet.create({
  divider: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
  compactDivider: { marginBottom: 7 },
  dividerLine: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: colors.inputBorder },
  googleButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minHeight: 44, gap: 12, borderWidth: 1, borderColor: isDark ? tc.border : colors.inputBorder, borderRadius: radius.md },
  googleText: { fontSize: 15, fontWeight: '600', color: tc.text },
  muted: { fontSize: 14, color: tc.textSecondary },
});
