import React, { useEffect } from 'react';
import { AccessibilityInfo, StyleSheet, useWindowDimensions, View, type ViewStyle } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { StatusBar } from 'expo-status-bar';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withSequence, withTiming } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import PetLayaLogo from '../components/PetLayaLogo';
import { colors } from '../theme/colors';

export default function SplashScreen() {
  const navigation = useNavigation<any>();
  const { width, height } = useWindowDimensions();
  const logoSize = Math.min(width * 0.74, height * 0.38, 300);
  const intro = useSharedValue(0);
  const shine = useSharedValue(0);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const continueToWelcome = (delay: number) => {
      timer = setTimeout(() => navigation.replace('Welcome'), delay);
    };
    AccessibilityInfo.isReduceMotionEnabled().then(reduced => {
      if (!active) return;
      if (reduced) {
        intro.value = 1;
        shine.value = 1;
        continueToWelcome(2500);
        return;
      }
      intro.value = withSequence(
        withTiming(1.04, { duration: 1550, easing: Easing.out(Easing.cubic) }),
        withTiming(1, { duration: 350, easing: Easing.out(Easing.quad) }),
      );
      shine.value = withDelay(1800, withTiming(1, { duration: 1800, easing: Easing.inOut(Easing.cubic) }));
      continueToWelcome(7000);
    }).catch(() => {
      if (active) {
        intro.value = 1;
        continueToWelcome(2500);
      }
    });
    return () => { active = false; if (timer) clearTimeout(timer); };
  }, [navigation, intro, shine]);

  const logoStyle = useAnimatedStyle((): ViewStyle => ({
    opacity: Math.min(1, intro.value * 1.4),
    transform: [
      { translateY: -28 * (1 - intro.value) },
      { scale: 0.76 + 0.24 * intro.value },
    ] as const,
  }));
  const shineClipStyle = useAnimatedStyle(() => ({
    opacity: Math.sin(Math.PI * shine.value) * 0.42,
    transform: [{ translateX: (logoSize - 30) * shine.value }],
  }));
  const shineStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -(logoSize - 30) * shine.value }],
  }));

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />
      <View pointerEvents="none" style={styles.waves} accessible={false} importantForAccessibility="no-hide-descendants">
        <Svg width="100%" height="100%" viewBox="0 0 390 150" preserveAspectRatio="none">
          <Path d="M0 56 C58 70 85 120 153 119 C232 118 278 42 390 28 L390 150 L0 150 Z" fill={colors.hoverBand} />
          <Path d="M0 100 C58 74 105 94 163 120 C229 150 281 106 390 72 L390 150 L0 150 Z" fill={colors.primarySoft} />
          <Path d="M0 125 C75 101 117 123 180 140 C257 161 325 112 390 103 L390 150 L0 150 Z" fill={colors.bannerEnd} opacity={0.75} />
        </Svg>
      </View>
      <View style={styles.center}>
        <Animated.View style={[{ width: logoSize, height: logoSize }, logoStyle]}>
          <PetLayaLogo size={logoSize} />
          <Animated.View pointerEvents="none" style={[styles.shineClip, { height: logoSize }, shineClipStyle]}>
            <Animated.View style={[{ width: logoSize, height: logoSize }, shineStyle]}>
              <PetLayaLogo size={logoSize} imageTintColor="#D8F6F2" showTagline={false} accessible={false} />
            </Animated.View>
          </Animated.View>
        </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.light.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  waves: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 150 },
  shineClip: { position: 'absolute', top: 0, left: 0, width: 30, overflow: 'hidden' },
});
