import { Platform, TurboModuleRegistry } from 'react-native';

export async function chooseGoogleAccount(email: string): Promise<string | null> {
  const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;

  if (Platform.OS !== 'android' && Platform.OS !== 'ios') {
    throw new Error('Use the PetLaya mobile app to continue with Google.');
  }
  if (!webClientId || (Platform.OS === 'ios' && !iosClientId) || !TurboModuleRegistry.get('RNGoogleSignin')) {
    throw new Error('Google sign-in is unavailable in this build. Sign in with your PetLaya password.');
  }

  const { GoogleSignin, isSuccessResponse } = await import('@react-native-google-signin/google-signin');
  GoogleSignin.configure({ webClientId, iosClientId });
  if (Platform.OS === 'android') await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  // Present a picker so a previously selected Google account can be changed.
  if (GoogleSignin.hasPreviousSignIn()) await GoogleSignin.signOut();
  const result = await GoogleSignin.signIn({ loginHint: email.trim() || undefined });
  if (!isSuccessResponse(result)) return null;
  if (!result.data.idToken) throw new Error('Google did not return a sign-in token. Please try again.');
  return result.data.idToken;
}
