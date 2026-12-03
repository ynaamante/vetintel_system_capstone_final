import React from 'react';
import { View, StyleSheet } from 'react-native';
import PetLayaLogo from './PetLayaLogo';

export default function AuthBrand() {
  return <View style={s.brand}><PetLayaLogo size={174} /></View>;
}
const s = StyleSheet.create({
  brand: { alignItems: 'center', width: 218, marginBottom: 12 },
});
