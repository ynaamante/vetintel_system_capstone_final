import React, { useEffect } from 'react';
import { Image, StyleSheet, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import Animated, {
  cancelAnimation,
  Easing,
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import { colors } from '../theme/colors';

const logo = require('../images/PetLayaSplashLogo.png');
const splashDuration = 4000;
const logoAspectRatio = 760 / 746;
const markFraction = 521 / 746;
const openingGradient = [colors.sidebar, colors.primarySoft, colors.bannerEnd] as const;

export default function SplashScreen({ onFinish }: { onFinish: () => void }) {
  const { width, height } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const logoWidth = Math.min(width * 0.48, height * 0.48, 320);
  const logoHeight = logoWidth / logoAspectRatio;
  const markHeight = logoHeight * markFraction;
  const markCenterOffset = (logoHeight - markHeight) / 2;
  const wipeDiameter = Math.hypot(width, height) * 1.15;
  const time = useSharedValue(reduceMotion ? splashDuration : 0);

  useEffect(() => {
    if (!reduceMotion) {
      time.value = withTiming(splashDuration, { duration: splashDuration, easing: Easing.linear });
    }

    const timer = setTimeout(onFinish, reduceMotion ? 500 : splashDuration);
    return () => {
      clearTimeout(timer);
      cancelAnimation(time);
    };
  }, [onFinish, reduceMotion, time]);

  const openingStyle = useAnimatedStyle(() => ({
    opacity: time.value < 1900 ? 1 : 0,
  }));

  const openingMarkStyle = useAnimatedStyle(() => ({
    height: markHeight * interpolate(time.value, [180, 850], [0, 1], Extrapolation.CLAMP),
  }));

  const wipeStyle = useAnimatedStyle(() => ({
    opacity: interpolate(time.value, [1250, 1380], [0, 1], Extrapolation.CLAMP),
    transform: [{
      scale: interpolate(time.value, [1320, 1420, 1720, 1900], [0.012, 0.055, 0.87, 1], Extrapolation.CLAMP),
    }],
  }));

  const lockupStyle = useAnimatedStyle(() => ({
    opacity: interpolate(time.value, [1450, 1620], [0, 1], Extrapolation.CLAMP),
    height: interpolate(
      time.value,
      [1700, 2050, 2140, 2440],
      [markHeight, logoHeight * 0.925, logoHeight * 0.925, logoHeight],
      Extrapolation.CLAMP,
    ),
    transform: [{
      translateY: interpolate(time.value, [1470, 2100], [markCenterOffset, 0], Extrapolation.CLAMP),
    }],
  }));

  const logoSize = { width: logoWidth, height: logoHeight };
  const markInset = logoWidth * 0.21;

  return (
    <View style={styles.screen}>
      <StatusBar style="dark" />
      {!reduceMotion && (
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.opening, openingStyle]}>
          <LinearGradient
            colors={openingGradient}
            locations={[0, 0.45, 1]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
          <View style={{ width: logoWidth, height: markHeight }}>
            <Animated.View style={[styles.reveal, { width: logoWidth - markInset, marginLeft: markInset }, openingMarkStyle]}>
              <Image
                source={logo}
                resizeMode="contain"
                style={[styles.openingLogo, logoSize, { left: -markInset }]}
              />
            </Animated.View>
          </View>
          <Animated.View
            style={[
              styles.wipe,
              { width: wipeDiameter, height: wipeDiameter, marginLeft: -wipeDiameter / 2, marginTop: -wipeDiameter / 2 },
              wipeStyle,
            ]}
          >
            <Svg width="100%" height="100%" viewBox="0 0 100 100">
              <Defs>
                <RadialGradient id="splashWipe" cx="50%" cy="50%" r="50%">
                  <Stop offset="0.87" stopColor={colors.white} />
                  <Stop offset="1" stopColor={colors.white} stopOpacity="0" />
                </RadialGradient>
              </Defs>
              <Circle cx="50" cy="50" r="50" fill="url(#splashWipe)" />
            </Svg>
          </Animated.View>
        </Animated.View>
      )}
      <View style={logoSize}>
        <Animated.View style={[styles.reveal, lockupStyle]}>
          <Image
            source={logo}
            style={logoSize}
            resizeMode="contain"
            accessible
            accessibilityLabel="PetLaya. Better Care. Healthier Pets."
          />
        </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white, overflow: 'hidden' },
  opening: { alignItems: 'center', justifyContent: 'center' },
  reveal: { overflow: 'hidden' },
  openingLogo: { position: 'absolute', top: 0, tintColor: colors.primary },
  wipe: { position: 'absolute', top: '50%', left: '50%' },
});
