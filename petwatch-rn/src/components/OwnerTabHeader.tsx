import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View, type StyleProp, type TextStyle } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Path } from 'react-native-svg';
import { useTheme } from '../context/ThemeContext';
import { useOwnerNotifications } from '../context/OwnerNotificationsContext';
import { colors } from '../theme/colors';

type Props = {
  title: string;
  subtitle?: string;
  panelOverlap: number;
  onBack?: () => void;
  search?: { expanded: boolean; onPress: () => void };
  onMenu?: () => void;
  titleStyle?: StyleProp<TextStyle>;
  showActions?: boolean;
};

export default function OwnerTabHeader({ title, subtitle, panelOverlap, onBack, search, onMenu, titleStyle, showActions = true }: Props) {
  const navigation = useNavigation<any>();
  const { top } = useSafeAreaInsets();
  const { colors: theme, isDark } = useTheme();
  const { notifications } = useOwnerNotifications();
  const unread = notifications.some(item => !item.read && !/outbreak|disease|epidemic/i.test(item.type));
  const accent = isDark ? colors.eucalyptus : colors.primary;
  const actionStyle = [styles.action, { backgroundColor: isDark ? theme.surface : colors.hoverRow }];

  return (
    <View style={[styles.header, { paddingTop: top + 8, paddingBottom: panelOverlap + 8 }]}>
      <LinearGradient colors={isDark ? [colors.dark.surface, colors.dark.background] : [colors.bannerEnd, colors.headerStart]}
        start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Svg width="100%" height="100%" viewBox="0 0 390 104" preserveAspectRatio="none">
          <Path d="M0 0H390V46C333 83 272 104 220 82C133 45 62 30 0 84Z" fill={colors.eucalyptus} opacity={0.29} />
          <Path d="M0 0H305C219 53 162 37 96 47C60 52 26 48 0 67Z" fill={colors.primary} opacity={0.13} />
        </Svg>
      </View>
      {onBack && (
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Go back" onPress={onBack} style={styles.back}>
          <Ionicons name="arrow-back" size={24} color={accent} />
        </TouchableOpacity>
      )}
      <View style={styles.copy}>
        <Text accessibilityRole="header" numberOfLines={onMenu ? 1 : undefined}
          style={[styles.title, onMenu && styles.conversationTitle, { color: isDark ? theme.text : colors.ink }, titleStyle]}>{title}</Text>
        {!!subtitle && <Text style={[styles.subtitle, { color: theme.textMuted }]}>{subtitle}</Text>}
      </View>
      {onMenu ? (
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Conversation options" onPress={onMenu} style={styles.menu}>
          <Ionicons name="ellipsis-vertical" size={20} color={accent} />
        </TouchableOpacity>
      ) : showActions && <View style={styles.actions}>
        {search ? (
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Search inbox" accessibilityState={{ expanded: search.expanded }}
            style={actionStyle} onPress={search.onPress}>
            <Ionicons name="search-outline" size={22} color={accent} />
          </TouchableOpacity>
        ) : (
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Open messages" style={actionStyle} onPress={() => navigation.navigate('Messages')}>
            <Ionicons name="mail-outline" size={21} color={accent} />
          </TouchableOpacity>
        )}
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={unread ? 'Open notifications, unread notifications' : 'Open notifications'}
          style={actionStyle} onPress={() => navigation.navigate('Notifications')}>
          <Ionicons name="notifications-outline" size={22} color={accent} />
          {unread && <View style={styles.dot} />}
        </TouchableOpacity>
      </View>}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 20 },
  copy: { flex: 1 },
  back: { width: 32, minHeight: 44, alignItems: 'flex-start', justifyContent: 'center' },
  title: { fontSize: 23, fontWeight: '700' },
  conversationTitle: { fontSize: 19, fontWeight: '800' },
  menu: { width: 36, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  subtitle: { fontSize: 13, lineHeight: 18, marginTop: 2 },
  actions: { flexDirection: 'row', gap: 9 },
  action: {
    width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center',
    shadowColor: colors.ink, shadowOpacity: 0.08, shadowRadius: 5, shadowOffset: { width: 0, height: 2 }, elevation: 2,
  },
  dot: { position: 'absolute', top: 5, right: 5, width: 8, height: 8, borderRadius: 4, backgroundColor: colors.danger },
});
