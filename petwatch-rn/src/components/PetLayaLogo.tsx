import React from 'react';
import { Image, StyleSheet, Text, View, type ColorValue, type ViewStyle } from 'react-native';
import { colors } from '../theme/colors';

type Props = {
  size?: number;
  style?: ViewStyle;
  accessibilityLabel?: string;
  imageTintColor?: ColorValue;
  showTagline?: boolean;
  accessible?: boolean;
};

const logo = require('../images/PetLayaLogo.png');

export default function PetLayaLogo({ size = 180, style, accessibilityLabel = 'PetLaya logo, care and support', imageTintColor = colors.primary, showTagline = true, accessible = true }: Props) {
  return (
    <View accessible={accessible} accessibilityRole={accessible ? 'image' : undefined} accessibilityLabel={accessible ? accessibilityLabel : undefined} style={[styles.container, { width: size, height: size }, style]}>
      <Image source={logo} accessible={false} resizeMode="contain" style={[styles.image, { tintColor: imageTintColor }]} />
      {showTagline && <Text allowFontScaling={false} style={[styles.tagline, { top: size * 0.87, fontSize: Math.max(10, size * 0.065), lineHeight: Math.max(13, size * 0.075), color: colors.primary }]}>care and support</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { position: 'relative', alignItems: 'center' },
  image: { width: '100%', height: '100%' },
  tagline: {
    position: 'absolute',
    alignSelf: 'center',
    color: colors.primary,
    fontWeight: '600',
    letterSpacing: 0.2,
    textAlign: 'center',
    width: '100%',
  },
});
