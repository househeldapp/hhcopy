import React, { useState } from 'react';
import { View, Pressable, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { Colors, Spacing } from '../../../src/constants';
import { useProfileStore, useNotificationStore } from '../../../src/stores';
import {
  Avatar,
  Button,
  KeyboardDoneBar,
  ScreenHero,
  Text,
  TextInput,
  Toast,
} from '../../../src/components/ui';

export default function ComposeNotification() {
  const router = useRouter();
  const profiles = useProfileStore(s => s.profiles);
  const addNotification = useNotificationStore(s => s.addNotification);

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [bodyFocused, setBodyFocused] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [toastVisible, setToastVisible] = useState(false);
  const [toastMessage, setToastMessage] = useState('');

  const allSelected = selectedIds.size === profiles.length;

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(profiles.map(p => p.id)));
    }
  };

  const toggleProfile = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const canSend = title.trim().length > 0 && selectedIds.size > 0;

  const handleSend = () => {
    selectedIds.forEach(profileId => {
      addNotification({
        id: `n-custom-${Date.now()}-${profileId}`,
        type: 'custom_alert',
        title: title.trim(),
        body: body.trim(),
        isRead: false,
        createdAt: new Date().toISOString(),
        data: { recipientId: profileId },
      });
    });
    setToastMessage(
      `Notification sent to ${selectedIds.size} recipient${selectedIds.size > 1 ? 's' : ''}`
    );
    setToastVisible(true);
    setTitle('');
    setBody('');
    setSelectedIds(new Set());
    setTimeout(() => router.back(), 1500);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHero title="Send Notification" onBack={() => router.back()} />

      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        <TextInput
          label="Title"
          value={title}
          onChangeText={setTitle}
          placeholder="Notification title"
        />
        <View style={styles.spacer} />
        <TextInput
          label="Message (optional)"
          value={body}
          onChangeText={setBody}
          placeholder="Add a message..."
          multiline
          onFocus={() => setBodyFocused(true)}
          onBlur={() => setBodyFocused(false)}
        />

        <Text variant="h3" style={styles.sectionTitleSpacing}>
          Recipients
        </Text>

        <Pressable
          style={styles.selectAllRow}
          onPress={toggleSelectAll}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: allSelected }}
        >
          <Ionicons
            name={allSelected ? 'checkbox' : 'square-outline'}
            size={24}
            color={allSelected ? Colors.primary : Colors.textTertiary}
          />
          <Text variant="body" weight="semiBold">
            Select All
          </Text>
        </Pressable>

        {profiles.map(profile => {
          const isSelected = selectedIds.has(profile.id);
          return (
            <Pressable
              key={profile.id}
              style={[styles.recipientRow, allSelected && styles.recipientRowDisabled]}
              onPress={() => !allSelected && toggleProfile(profile.id)}
              disabled={allSelected}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: isSelected }}
            >
              <Avatar
                name={profile.name}
                size="sm"
                backgroundColor={profile.avatarColor ?? undefined}
              />
              <View style={styles.recipientInfo}>
                <Text variant="body" weight="medium">
                  {profile.name}
                </Text>
                <Text variant="caption" color={Colors.textSecondary}>
                  {profile.role === 'admin' ? 'Parent' : 'Child'}
                </Text>
              </View>
              <Ionicons
                name={isSelected ? 'checkbox' : 'square-outline'}
                size={24}
                color={isSelected ? Colors.primary : Colors.textTertiary}
              />
            </Pressable>
          );
        })}

        <View style={styles.sendButtonWrapper}>
          <Button title="Send Notification" onPress={handleSend} fullWidth disabled={!canSend} />
        </View>
      </ScrollView>

      <Toast
        message={toastMessage}
        type="success"
        visible={toastVisible}
        onHide={() => setToastVisible(false)}
      />
      <KeyboardDoneBar visible={bodyFocused} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scrollContent: {
    padding: Spacing.md,
    paddingBottom: Spacing.lg,
  },
  spacer: { height: Spacing.sm },
  sectionTitleSpacing: {
    marginTop: Spacing.lg,
    marginBottom: Spacing.sm,
  },
  selectAllRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    minHeight: 44,
  },
  recipientRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    minHeight: 44,
  },
  recipientRowDisabled: { opacity: 0.5 },
  recipientInfo: { flex: 1 },
  sendButtonWrapper: { marginTop: Spacing.lg },
});
