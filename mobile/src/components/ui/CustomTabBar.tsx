import React from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { Colors, Layout, Spacing, BorderRadius, Shadows } from '../../constants';
import { Text } from './Text';

type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

interface TabMeta {
  label: string;
  icon: IoniconName;
}

// Only routes listed here render on the bar. CR2 sub-routes (href: null on the
// Tabs.Screen) are filtered out by the href check below as well.
const TAB_META: Record<string, TabMeta> = {
  index: { label: 'Home', icon: 'home-outline' },
  'chores/index': { label: 'My Chores', icon: 'checkmark-done-outline' },
  'rewards/index': { label: 'Rewards', icon: 'gift-outline' },
  'profile/index': { label: 'Profile', icon: 'person-outline' },
};

function shouldHideBar(tabBarStyle: unknown): boolean {
  if (!tabBarStyle) return false;
  const items = Array.isArray(tabBarStyle) ? tabBarStyle : [tabBarStyle];
  return items.some(item => {
    if (item && typeof item === 'object' && 'display' in item) {
      return (item as { display?: string }).display === 'none';
    }
    return false;
  });
}

// Expo Router's typed-routes overload narrows navigation.navigate to `never`;
// custom tab bars need the vanilla React Navigation signature.
type LooseNavigate = (name: string, params?: object) => void;

export const CustomTabBar: React.FC<BottomTabBarProps> = ({ state, descriptors, navigation }) => {
  const insets = useSafeAreaInsets();

  // Hide the bar entirely on CR2 sub-routes (they set tabBarStyle.display='none').
  const focusedOptions = descriptors[state.routes[state.index].key].options;
  if (shouldHideBar(focusedOptions.tabBarStyle)) return null;

  const visibleTabs = state.routes
    .map((route, index) => ({ route, index, meta: TAB_META[route.name] }))
    .filter(({ route, meta }) => {
      if (meta == null) return false;
      const options = descriptors[route.key].options as { href?: unknown };
      return options.href !== null;
    });

  return (
    <View style={[styles.outer, { paddingBottom: Math.max(insets.bottom, Spacing.sm) }]}>
      <View style={styles.pill}>
        {visibleTabs.map(({ route, index, meta }) => {
          const focused = state.index === index;
          const tint = focused ? Colors.primary : Colors.textSecondary;

          const onPress = () => {
            const event = navigation.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });
            if (!focused && !event.defaultPrevented) {
              (navigation.navigate as LooseNavigate)(
                route.name,
                route.params as object | undefined
              );
            }
          };

          const onLongPress = () => {
            navigation.emit({ type: 'tabLongPress', target: route.key });
          };

          return (
            <Pressable
              key={route.key}
              onPress={onPress}
              onLongPress={onLongPress}
              accessibilityRole="button"
              accessibilityState={focused ? { selected: true } : {}}
              accessibilityLabel={meta.label}
              style={[styles.tab, focused && styles.tabActive]}
            >
              <Ionicons name={meta.icon} size={22} color={tint} />
              <Text
                variant="caption"
                color={tint}
                style={styles.label}
                numberOfLines={1}
                adjustsFontSizeToFit
                maxFontSizeMultiplier={Layout.tabLabelMaxFontScale}
              >
                {meta.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  outer: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.xs,
    backgroundColor: 'transparent',
  },
  pill: {
    flexDirection: 'row',
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.navPill,
    padding: Spacing.xs,
    gap: Spacing.xs,
    ...Shadows.md,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    // Tighter vertical inset per spec; explicit literal since no Spacing token
    // below xs (8) exists and the gap is deliberately fine-grained here.
    paddingVertical: 6,
    paddingHorizontal: Spacing.xs,
    borderRadius: BorderRadius.full,
    gap: 2,
  },
  tabActive: {
    backgroundColor: Colors.navBarActiveBg,
  },
  label: {
    marginTop: 2,
  },
});
