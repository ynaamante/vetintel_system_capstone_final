import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, Image, ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useOnboarding } from '../context/OnboardingContext';
import { colors, gradients } from '../theme/colors';
import Svg, { Defs, LinearGradient as SvgGradient, Path, Stop } from 'react-native-svg';

const features = [
  { title: 'Pet health records', description: 'Access vaccinations and medical records for every pet.', icon: 'clipboard-plus-outline' },
  { title: 'Easy appointments', description: 'Book and manage your veterinary visits with ease.', icon: 'calendar-month-outline' },
  { title: 'Nearby clinics', description: 'Find trusted veterinary clinics close to you.', icon: 'map-marker-radius-outline' },
  { title: 'Care guidance', description: 'Get practical tips and reminders for your pet’s well-being.', icon: 'book-open-variant-outline' },
] as const;

const logo = require('../images/PetLayaSplashLogo.png');
const maxWidth = 480;

export default function WelcomeScreen() {
  const navigation = useNavigation<any>();
  const { completeOnboarding } = useOnboarding();
  const { height, width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const logoWidth = Math.min(Math.min(maxWidth, width - insets.left - insets.right) * 0.39, 172);
  const compact = height - insets.top - insets.bottom < 700 || width < 350;
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState('');
  const reveal = useSharedValue(0);

  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled().then(reduced => {
      if (active) reveal.value = reduced ? 1 : withTiming(1, { duration: 420, easing: Easing.out(Easing.cubic) });
    }).catch(() => { if (active) reveal.value = 1; });
    return () => { active = false; };
  }, [reveal]);

  const revealStyle = useAnimatedStyle(() => ({
    opacity: reveal.value,
    transform: [{ translateY: (1 - reveal.value) * 10 }],
  }));

  const skip = async () => {
    if (leaving) return;
    setLeaving(true);
    setError('');
    try {
      await completeOnboarding();
    } catch {
      setError('Unable to continue. Please try again.');
      setLeaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.screen} edges={['left', 'right']}>
      <View pointerEvents="none" style={styles.topWaves}>
        <Svg width="100%" height="100%" viewBox="0 0 390 86" preserveAspectRatio="none">
          <Path d="M0 0H390V68C306 84 230 6 147 20C83 29 38 67 0 78Z" fill={colors.headerStart} />
          <Path d="M0 0H390V28C310 76 249 33 194 18C128 0 63 29 0 52Z" fill={colors.bannerEnd} />
        </Svg>
      </View>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        <View style={[styles.page, { paddingTop: insets.top }]}>
          <Animated.View style={[styles.content, compact && styles.contentCompact, revealStyle]}>
            <View style={styles.header}>
              <Image
                source={logo}
                resizeMode="contain"
                style={{ width: logoWidth, height: logoWidth * 746 / 760 }}
                accessible
                accessibilityLabel="PetLaya. Better Care. Healthier Pets."
              />
              <View style={styles.accent} />
              <Text accessibilityRole="header" style={styles.heading}>
                Welcome to <Text style={styles.brand}>PetLaya</Text>
              </Text>
              <Text style={styles.subtitle}>Manage your pet’s health, appointments, and care—all in one place.</Text>
            </View>

            <View style={styles.features}>
              {features.map(feature => (
                <View key={feature.title} style={styles.featureCard}>
                  <View style={styles.iconTile} accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                    <MaterialCommunityIcons name={feature.icon} size={32} color={colors.ink} />
                  </View>
                  <View style={styles.divider} />
                  <View style={styles.featureCopy}>
                    <Text style={styles.featureTitle}>{feature.title}</Text>
                    <Text style={styles.featureDescription}>{feature.description}</Text>
                  </View>
                </View>
              ))}
            </View>

            <View style={styles.actions}>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Take a quick tour"
                disabled={leaving}
                onPress={() => navigation.navigate('Walkthrough')}
                activeOpacity={0.85}
                style={styles.tourButton}
              >
                <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.tourGradient}>
                  <Text style={styles.tourText}>Take a Quick Tour</Text>
                </LinearGradient>
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Skip the tour for now"
                disabled={leaving}
                onPress={skip}
                activeOpacity={0.7}
                style={styles.skipButton}
              >
                <Text style={styles.skipText}>{leaving ? 'Continuing…' : 'Skip for Now'}</Text>
              </TouchableOpacity>
              {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
            </View>
          </Animated.View>
          <View pointerEvents="none" style={[styles.footer, { height: 54 + insets.bottom }]}>
            <Svg width="100%" height="100%" viewBox="0 0 390 58" preserveAspectRatio="none">
              <Defs>
                <SvgGradient id="welcomeFooter" x1="0%" y1="0%" x2="100%" y2="0%">
                  <Stop offset="0" stopColor={colors.eucalyptus} />
                  <Stop offset="1" stopColor={colors.primary} stopOpacity="0.8" />
                </SvgGradient>
              </Defs>
              <Path d="M0 19C83 0 118 53 195 45C268 37 315 -11 390 4V58H0Z" fill={colors.bannerEnd} />
              <Path d="M0 42C102 16 145 58 235 49C296 43 343 25 390 27V58H0Z" fill="url(#welcomeFooter)" />
            </Svg>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.light.background },
  scrollContent: { flexGrow: 1, alignItems: 'center' },
  page: { flexGrow: 1, width: '100%', maxWidth },
  content: { paddingTop: 28, paddingHorizontal: 24 },
  contentCompact: { paddingTop: 20, paddingHorizontal: 18 },
  header: { alignItems: 'center' },
  topWaves: { position: 'absolute', top: 0, left: 0, right: 0, height: 86 },
  accent: { width: 39, height: 3, borderRadius: 2, backgroundColor: colors.eucalyptus, marginTop: 17, marginBottom: 22 },
  heading: { color: colors.ink, fontSize: 27, fontWeight: '800', textAlign: 'center' },
  brand: { color: colors.primary },
  subtitle: { color: colors.text, fontSize: 14, lineHeight: 19, textAlign: 'center', maxWidth: 300, marginTop: 5 },
  features: { gap: 13, marginTop: 22 },
  featureCard: { flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 14, gap: 9, backgroundColor: colors.hoverMenu },
  iconTile: { width: 46, height: 46, borderRadius: 14, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  divider: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch', marginVertical: 3, backgroundColor: colors.sidebarBorder },
  featureCopy: { flex: 1, minWidth: 0 },
  featureTitle: { fontSize: 16, fontWeight: '700', lineHeight: 20, color: colors.ink, marginBottom: 2 },
  featureDescription: { fontSize: 12, lineHeight: 16, color: colors.text },
  actions: { marginTop: 20 },
  tourButton: { borderRadius: 13, overflow: 'hidden' },
  tourGradient: { minHeight: 46, alignItems: 'center', justifyContent: 'center', paddingVertical: 9, paddingHorizontal: 16 },
  tourText: { fontSize: 18, fontWeight: '700', color: colors.white, textAlign: 'center' },
  skipButton: { marginTop: 3, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingVertical: 8 },
  skipText: { fontSize: 15, fontWeight: '600', color: colors.primary, textAlign: 'center' },
  error: { fontSize: 12, lineHeight: 18, textAlign: 'center', color: colors.dangerText, marginTop: 4 },
  footer: { marginTop: 'auto', width: '100%' },
});
