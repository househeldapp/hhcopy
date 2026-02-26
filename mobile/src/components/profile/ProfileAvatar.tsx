import React, { useRef } from 'react';
import { Pressable, Animated, StyleSheet, Text } from 'react-native';
import { Colors, Typography, Spacing } from '../../constants';
import { Avatar } from '../ui/Avatar';
import { Badge } from '../ui/Badge';
import type { Profile } from '../../types';

interface ProfileAvatarProps {
  profile: Profile;
  size?: 'md' | 'lg';
  onPress?: () => void;
}

export const ProfileAvatar: React.FC<ProfileAvatarProps> = ({
  profile,
  size = 'lg',
  onPress,
}) => {
  const scaleAnim = useRef(new Animated.Value(1)).current;

  const handlePressIn = () => {
    Animated.spring(scaleAnim, {
      toValue: 0.95,
      useNativeDriver: true,
    }).start();
  };

  const handlePressOut = () => {
    Animated.spring(scaleAnim, {
      toValue: 1,
      useNativeDriver: true,
    }).start();
  };

  const roleLabel = profile.role === 'admin' ? 'Parent' : 'Child';
  const nameStyle = size === 'lg' ? styles.nameLarge : styles.nameMedium;

  const content = (
    <Animated.View
      style={[
        styles.container,
        { transform: [{ scale: scaleAnim }] },
      ]}
    >
      <Avatar
        name={profile.name}
        imageUrl={profile.avatarUrl}
        size={size}
      />
      <Text style={nameStyle}>{profile.name}</Text>
      <Badge label={roleLabel} />
    </Animated.View>
  );

  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
      >
        {content}
      </Pressable>
    );
  }

  return content;
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    gap: Spacing.xs,
  },
  nameLarge: {
    ...Typography.bodyLarge,
    color: Colors.textPrimary,
    textAlign: 'center',
  },
  nameMedium: {
    ...Typography.body,
    color: Colors.textPrimary,
    textAlign: 'center',
  },
});
