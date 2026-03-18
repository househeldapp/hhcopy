import React, { useState } from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius, Shadows } from '../../../src/constants';
import { useProfileStore, useNotificationStore } from '../../../src/stores';
import { Avatar, Button, Toast } from '../../../src/components/ui';
import { TextInput } from '../../../src/components/ui/TextInput';

export default function ComposeNotification() {
  const router = useRouter();
  const profiles = useProfileStore((s) => s.profiles);
  const addNotification = useNotificationStore((s) => s.addNotification);

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [toastVisible, setToastVisible] = useState(false);
  const [toastMessage, setToastMessage] = useState('');

  const allSelected = selectedIds.size === profiles.length;

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(profiles.map((p) => p.id)));
    }
  };

  const toggleProfile = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const canSend = title.trim().length > 0 && selectedIds.size > 0;

  const handleSend = () => {
    selectedIds.forEach((profileId) => {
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
    setToastMessage(`Notification sent to ${selectedIds.size} recipient${selectedIds.size > 1 ? 's' : ''}`);
    setToastVisible(true);
    setTitle('');
    setBody('');
    setSelectedIds(new Set());
    setTimeout(() => router.back(), 1500);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {/* Header */}
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <Text style={styles.headerTitle}>Send Notification</Text>
        <View style={styles.backButton} />
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Form */}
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
        />

        {/* Recipient picker */}
        <Text style={styles.sectionTitle}>Recipients</Text>

        <Pressable style={styles.selectAllRow} onPress={toggleSelectAll}>
          <Ionicons
            name={allSelected ? 'checkbox' : 'square-outline'}
            size={24}
            color={allSelected ? Colors.primary : Colors.textTertiary}
          />
          <Text style={styles.selectAllText}>Select All</Text>
        </Pressable>

        {profiles.map((profile) => {
          const isSelected = selectedIds.has(profile.id);
          return (
            <Pressable
              key={profile.id}
              style={[styles.recipientRow, allSelected && styles.recipientRowDisabled]}
              onPress={() => !allSelected && toggleProfile(profile.id)}
              disabled={allSelected}
            >
              <Avatar
                name={profile.name}
                size="sm"
                backgroundColor={profile.avatarColor ?? undefined}
              />
              <View style={styles.recipientInfo}>
                <Text style={styles.recipientName}>{profile.name}</Text>
                <Text style={styles.recipientRole}>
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
          <Button
            title="Send Notification"
            onPress={handleSend}
            fullWidth
            disabled={!canSend}
          />
        </View>
      </ScrollView>

      <Toast
        message={toastMessage}
        type="success"
        visible={toastVisible}
        onHide={() => setToastVisible(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  backButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    ...Typography.h2,
    color: Colors.textPrimary,
  },
  scrollContent: {
    padding: Spacing.md,
    paddingBottom: Spacing.lg,
  },
  spacer: {
    height: Spacing.sm,
  },
  sectionTitle: {
    ...Typography.h3,
    color: Colors.textPrimary,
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
  selectAllText: {
    ...Typography.body,
    color: Colors.textPrimary,
    fontFamily: Typography.fontFamily.semiBold,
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
  recipientRowDisabled: {
    opacity: 0.5,
  },
  recipientInfo: {
    flex: 1,
  },
  recipientName: {
    ...Typography.body,
    color: Colors.textPrimary,
    fontFamily: Typography.fontFamily.medium,
  },
  recipientRole: {
    ...Typography.caption,
    color: Colors.textSecondary,
  },
  sendButtonWrapper: {
    marginTop: Spacing.lg,
  },
});
