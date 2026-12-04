import React from 'react';
import { Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { ClipPath, Defs, Image as SvgImage, Path } from 'react-native-svg';
import { useTheme } from '../context/ThemeContext';
import { colors } from '../theme/colors';

const logo = require('../images/PetLayaSplashLogo.png');
const pets = require('../images/PetLayaAuthPets.jpg');

export default function PetLayaAuthLayout({ children, compact = false }: { children: React.ReactNode; compact?: boolean }) {
  const { colors: theme, isDark } = useTheme();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const logoWidth = Math.min(compact ? 94 : 126, width * 0.37);

  return (
    <SafeAreaView style={styles.screen} edges={['left', 'right', 'bottom']}>
      <LinearGradient
        colors={isDark ? [colors.dark.background, colors.dark.surface] : [colors.headerStart, colors.statStart, colors.primarySoft]}
        locations={isDark ? [0, 1] : [0, 0.42, 1]}
        style={StyleSheet.absoluteFill}
      />
      <View pointerEvents="none" accessible={false} style={styles.top}>
        <Svg width="100%" height="100%" viewBox="0 0 390 120" preserveAspectRatio="none">
          <Path d="M0 0H390V49C284 109 210 17 127 49C73 70 41 109 0 119Z" fill={colors.bannerEnd} />
          <Path d="M0 0H390V16C315 52 260 5 188 18C109 29 71 83 0 96Z" fill={colors.eucalyptus} opacity={0.7} />
          <Path d="M0 0H226C100 11 77 67 0 81Z" fill={colors.primary} opacity={0.32} />
        </Svg>
      </View>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.screen}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          alwaysBounceVertical={false}
          overScrollMode="never"
          contentContainerStyle={[styles.content, { paddingTop: insets.top + (compact ? 10 : 18) }]}
        >
          <Image source={logo} resizeMode="contain" style={{ width: logoWidth, height: logoWidth * 746 / 760 }}
            accessible accessibilityRole="image" accessibilityLabel="PetLaya. Better Care. Healthier Pets." />
          <View style={[styles.card, compact && styles.compactCard, { backgroundColor: theme.surface }]}>{children}</View>
          <View pointerEvents="none" accessible={false} style={[styles.footer, compact && styles.compactFooter]}>
            <Svg width="100%" height="100%" viewBox="0 0 390 160" preserveAspectRatio="none">
              <Path d="M0 103C74 58 138 103 220 72C283 49 318 3 390 9V160H0Z" fill={colors.bannerEnd} />
              <Path d="M0 124C63 81 148 143 238 86C301 46 332 35 390 66V160H0Z" fill={colors.eucalyptus} opacity={0.76} />
              <Path d="M0 131C60 145 136 166 220 155C297 145 345 117 390 115V160H0Z" fill={colors.primary} opacity={0.64} />
            </Svg>
            <View style={styles.pets}>
              <Svg width="100%" height="100%" viewBox="1210 245 1350 1255" preserveAspectRatio="xMaxYMax meet">
                <Defs>
                  <ClipPath id="authPets">
                    <Path d="M1261 1500C1234 1435 1258 1329 1293 1241C1322 1176 1304 1115 1312 1032C1315 982 1334 946 1351 926C1345 914 1372 908 1386 900C1388 875 1413 864 1440 869C1468 841 1524 849 1568 854C1611 863 1655 881 1680 875C1708 857 1767 819 1791 823C1815 854 1804 924 1783 979C1769 1009 1773 1061 1779 1106C1783 1167 1808 1222 1831 1286C1855 1369 1866 1452 1858 1500Z" />
                    <Path d="M1862 1500C1879 1437 1900 1385 1932 1349C1885 1300 1891 1237 1913 1196C1863 1188 1842 1167 1859 1155C1873 1153 1884 1144 1889 1136C1862 1123 1853 1109 1870 1100C1902 1084 1907 1051 1928 1033C1901 1029 1868 1015 1862 997C1929 995 1928 959 1981 908C1941 850 1918 814 1879 778C1812 750 1768 714 1742 671C1727 648 1714 621 1724 597C1738 578 1763 583 1782 574C1775 549 1789 555 1800 578C1817 562 1833 576 1843 603L1862 609C1842 582 1824 546 1815 520C1796 464 1798 401 1806 350C1811 320 1822 278 1851 269C1884 258 1923 295 1948 316C2020 367 2042 368 2106 411C2133 432 2162 454 2193 446C2246 423 2302 425 2330 459C2385 488 2420 535 2444 577C2468 609 2481 643 2487 687C2486 740 2474 774 2506 817C2536 852 2550 884 2560 905V1500Z" />
                  </ClipPath>
                </Defs>
                <SvgImage href={pets} width={2560} height={1500} clipPath="url(#authPets)" />
              </Svg>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  top: { position: 'absolute', top: 0, left: 0, right: 0, height: 104 },
  content: { flexGrow: 1, alignItems: 'center' },
  card: {
    width: '92%', maxWidth: 440, marginTop: 18, marginBottom: 12, padding: 21, borderRadius: 28,
    shadowColor: colors.ink, shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.13, shadowRadius: 14, elevation: 5,
  },
  compactCard: { marginTop: 12, marginBottom: 8, paddingHorizontal: 18, paddingVertical: 14 },
  footer: { width: '100%', flexBasis: 0, flexGrow: 1, minHeight: 74 },
  compactFooter: { minHeight: 48 },
  pets: { position: 'absolute', bottom: 0, right: 0, width: 202, height: '100%', maxHeight: 188 },
});
