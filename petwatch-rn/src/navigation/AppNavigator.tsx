import React, { useCallback, useState } from 'react';
import { View, Text } from 'react-native';
import { DarkTheme, DefaultTheme, NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import NavigationIcon from '../components/NavigationIcon';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { useOnboarding } from '../context/OnboardingContext';
import { colors } from '../theme/colors';
import { useOwnerNotifications } from '../context/OwnerNotificationsContext';

import SplashScreen from '../screens/SplashScreen';
import WelcomeScreen from '../screens/WelcomeScreen';
import WalkthroughScreen from '../screens/WalkthroughScreen';
import TooltipGuideScreen from '../screens/TooltipGuideScreen';
import LoginScreen from '../screens/LoginScreen';
import ForgotPasswordScreen from '../screens/ForgotPasswordScreen';
import RegisterScreen from '../screens/RegisterScreen';
import VerifyEmailScreen from '../screens/VerifyEmailScreen';
import ClinicSelectionScreen from '../screens/ClinicSelectionScreen';
import HomeScreen from '../screens/HomeScreen';
import MessagesScreen from '../screens/MessagesScreen';
import ClinicConversationScreen from '../screens/ClinicConversationScreen';
import AlertsScreen, { isDiseaseAlert } from '../screens/AlertsScreen';
import AppointmentsScreen from '../screens/AppointmentsScreen';
import AppointmentDetailsScreen from '../screens/AppointmentDetailsScreen';
import ProfileScreen from '../screens/ProfileScreen';
import EditOwnerProfileScreen from '../screens/EditOwnerProfileScreen';
import PersonalContactInformationScreen from '../screens/PersonalContactInformationScreen';
import NotificationPreferencesScreen from '../screens/NotificationPreferencesScreen';
import PetDetailsScreen from '../screens/PetDetailsScreen';
import PetProfileScreen from '../screens/PetProfileScreen';
import EditPetProfileScreen from '../screens/EditPetProfileScreen';
import ArchivedPetsScreen from '../screens/ArchivedPetsScreen';
import AddPetScreen from '../screens/AddPetScreen';
import ReportSymptomsScreen from '../screens/ReportSymptomsScreen';
import VaccinationsScreen from '../screens/VaccinationsScreen';
import HealthHistoryScreen from '../screens/HealthHistoryScreen';
import HealthReportScreen from '../screens/HealthReportScreen';
import HealthRecordDetailsScreen from '../screens/HealthRecordDetailsScreen';
import BookAppointmentScreen from '../screens/BookAppointmentScreen';
import NearbyClinicsScreen from '../screens/NearbyClinicsScreen';
import HealthTipsScreen from '../screens/HealthTipsScreen';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();
const HomeStack = createNativeStackNavigator();

function HomeNav() {
  return <HomeStack.Navigator id="HomeStack" screenOptions={{ headerShown: false, animation: 'none' }}>
    <HomeStack.Screen name="HomeOverview" component={HomeScreen} />
    <HomeStack.Screen name="NearbyClinics" component={NearbyClinicsScreen} />
    <HomeStack.Screen name="HealthTips" component={HealthTipsScreen} />
  </HomeStack.Navigator>;
}


function TabNav() {
  const { colors: tc, isDark } = useTheme();
  const { bottom } = useSafeAreaInsets();
  const { notifications } = useOwnerNotifications();
  const unread = notifications.filter(item => !item.read && isDiseaseAlert(item)).length;
  return (
    <Tab.Navigator id="MainTabs" screenOptions={({ route }) => ({
      headerShown: false,
      animation: 'none',
      tabBarStyle: { backgroundColor: tc.surface, borderTopColor: tc.border, height: 62 + bottom, paddingTop: 6, paddingBottom: 8 + bottom },
      tabBarActiveTintColor: isDark ? colors.chart2 : colors.primary,
      tabBarLabelStyle: { fontSize: 12 },
      tabBarLabel: ({ focused, color }) => <View style={{ alignItems: 'center' }}><Text style={{ color, fontSize: 12, fontWeight: focused ? '700' : '400' }}>{route.name}</Text>{focused && <View style={{ position: 'absolute', bottom: -7, height: 3, width: 40, borderRadius: 2, backgroundColor: color }} />}</View>,
      tabBarInactiveTintColor: isDark ? tc.textSecondary : colors.ink,
      tabBarIcon: ({ focused, color }) => {
        return <View style={{ width: 47, height: 27, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: focused ? (isDark ? colors.primarySoftDark : colors.primarySoft) : 'transparent' }}><NavigationIcon name={route.name} color={color} /></View>;
      },
    })}>
      <Tab.Screen name="Home" component={HomeNav} />
      <Tab.Screen name="Appointments" component={AppointmentsScreen} />
      <Tab.Screen name="Alerts" component={AlertsScreen} options={{ tabBarBadge: unread > 0 ? unread : undefined, tabBarBadgeStyle: { backgroundColor: colors.danger } }} />
      <Tab.Screen name="Profile" component={ProfileScreen} />
    </Tab.Navigator>
  );
}

export default function AppNavigator() {
  const [hasFinishedSplash, setHasFinishedSplash] = useState(false);
  const finishSplash = useCallback(() => setHasFinishedSplash(true), []);
  const { isLoggedIn, needsFirstPet, isRestoring } = useAuth();
  const { hasSeenOnboarding } = useOnboarding();
  const { colors: tc, isDark } = useTheme();
  const baseTheme = isDark ? DarkTheme : DefaultTheme;
  const navigationTheme = {
    ...baseTheme,
    colors: {
      primary: isDark ? colors.chart2 : colors.primary,
      background: tc.background,
      card: tc.surface,
      text: tc.text,
      border: tc.border,
      notification: colors.danger,
    },
  };

  if (!hasFinishedSplash || isRestoring) {
    return <SplashScreen onFinish={finishSplash} />;
  }

  return (
    <NavigationContainer theme={navigationTheme}>
      <Stack.Navigator id="RootStack" screenOptions={{ headerShown: false, animation: 'none' }}>
        {!hasSeenOnboarding ? (
          // Onboarding flow
          <>
            <Stack.Screen name="Welcome" component={WelcomeScreen} />
            <Stack.Screen name="Walkthrough" component={WalkthroughScreen} />
            <Stack.Screen name="TooltipGuide" component={TooltipGuideScreen} />
          </>
        ) : !isLoggedIn ? (
          // Auth flow
          <>
            <Stack.Screen name="Login" component={LoginScreen} />
            <Stack.Screen name="ForgotPassword" component={ForgotPasswordScreen} />
            <Stack.Screen name="Register" component={RegisterScreen} />
            <Stack.Screen name="VerifyEmail" component={VerifyEmailScreen} />
            <Stack.Screen name="ClinicSelection" component={ClinicSelectionScreen} />
          </>
        ) : (
          // App flow
          <>
            {needsFirstPet && <Stack.Screen name="AddPet" component={AddPetScreen} />}
            <Stack.Screen name="Main" component={TabNav} />
            <Stack.Screen name="EditProfile" component={EditOwnerProfileScreen} options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="NotificationPreferences" component={NotificationPreferencesScreen} options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="NearbyClinicsFromProfile" component={NearbyClinicsScreen} options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="PersonalContactInformation" component={PersonalContactInformationScreen} options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="Messages" component={MessagesScreen} />
            <Stack.Screen name="ClinicConversation" component={ClinicConversationScreen} />
            <Stack.Screen name="Notifications" component={AlertsScreen} />
            <Stack.Screen name="ArchivedPets" component={ArchivedPetsScreen} />
            <Stack.Screen name="PetProfile" component={PetProfileScreen} />
            <Stack.Screen name="EditPetProfile" component={EditPetProfileScreen} options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="PetDetails" component={PetDetailsScreen} />
            {!needsFirstPet && <Stack.Screen name="AddPet" component={AddPetScreen} />}
            <Stack.Screen name="ReportSymptoms" component={ReportSymptomsScreen} />
            <Stack.Screen name="Vaccinations" component={VaccinationsScreen} />
            <Stack.Screen name="HealthHistory" component={HealthHistoryScreen} />
            <Stack.Screen name="HealthReport" component={HealthReportScreen} />
            <Stack.Screen name="HealthRecordDetails" component={HealthRecordDetailsScreen} options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="BookAppointment" component={BookAppointmentScreen} />
            <Stack.Screen name="AppointmentDetails" component={AppointmentDetailsScreen} options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="HealthTips" component={HealthTipsScreen} />
            <Stack.Screen name="ClinicSelection" component={ClinicSelectionScreen} />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}
