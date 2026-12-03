import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFonts } from 'expo-font';

type ToastVariant = 'success' | 'error' | 'info';

export default function ConversationToast({ text1, text2, variant = 'success' }: { text1?: string; text2?: string; variant?: ToastVariant }) {
  const [loaded] = useFonts({ VetIntelToastBold: require('../assets/fonts/Lato-Bold.ttf') });
  const iconName = variant === 'error' ? 'alert-circle-outline' : variant === 'info' ? 'information-circle-outline' : 'checkmark';
  return <LinearGradient colors={['#F0FBF8', '#E4F6F1']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.banner} accessibilityRole="alert" accessibilityLiveRegion="polite">
    <View pointerEvents="none" style={s.wave} />
    <View style={s.iconWrap}><Ionicons name={iconName} size={26} color="#07594B" /></View>
    <View style={s.divider} />
    <View style={s.content}>
      <Text style={[s.title, loaded && { fontFamily: 'VetIntelToastBold', fontWeight: 'normal' }]}>{text1}</Text>
      {!!text2 && <Text style={s.description}>{text2}</Text>}
    </View>
  </LinearGradient>;
}

const s = StyleSheet.create({
  banner: { width: '94%', maxWidth: 460, minHeight: 76, borderRadius: 20, borderWidth: 1.25, borderColor: '#07594B', paddingHorizontal: 13, paddingVertical: 11, flexDirection: 'row', alignItems: 'center', gap: 10, overflow: 'hidden', shadowColor: '#07594B', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.12, shadowRadius: 8, elevation: 4 },
  wave: { position: 'absolute', width: 190, height: 78, right: -50, bottom: -47, borderRadius: 100, backgroundColor: 'rgba(143, 220, 199, 0.42)', transform: [{ rotate: '-17deg' }] },
  iconWrap: { width: 40, height: 40, borderWidth: 2.5, borderColor: '#07594B', borderRadius: 20, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  divider: { width: 1.5, height: 44, backgroundColor: 'rgba(7, 89, 75, 0.25)', flexShrink: 0 },
  content: { flex: 1 },
  title: { color: '#064E43', fontSize: 16, lineHeight: 20, fontWeight: '700' },
  description: { color: '#244B47', fontSize: 13, lineHeight: 17, marginTop: 2 },
});
