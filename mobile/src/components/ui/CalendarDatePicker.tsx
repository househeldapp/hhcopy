import React, { useState } from 'react';
import { View, Text, Pressable, StyleSheet, Platform, LayoutAnimation } from 'react-native';
import DateTimePicker, { DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius } from '../../constants';

interface CalendarDatePickerProps {
  value: Date;
  onChange: (date: Date) => void;
  label: string;
  minimumDate?: Date;
  maximumDate?: Date;
  style?: object;
}

function formatDate(date: Date): string {
  return date.toLocaleDateString('en-US', {
    weekday: 'short',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

export function CalendarDatePicker({
  value,
  onChange,
  label,
  minimumDate,
  maximumDate,
  style,
}: CalendarDatePickerProps) {
  const [showPicker, setShowPicker] = useState(false);

  const handleChange = (_event: DateTimePickerEvent, date?: Date) => {
    if (Platform.OS === 'android') {
      setShowPicker(false);
    }
    if (date) {
      onChange(date);
    }
  };

  return (
    <View style={[styles.container, style]}>
      <Text style={styles.label}>{label}</Text>

      <Pressable
        style={styles.pressable}
        onPress={() => {
          LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
          setShowPicker(!showPicker);
        }}
      >
        <Ionicons name="calendar-outline" size={20} color={Colors.textSecondary} />
        <Text style={styles.valueText}>{formatDate(value)}</Text>
        <Ionicons
          name={showPicker ? 'chevron-up' : 'chevron-down'}
          size={16}
          color={Colors.textTertiary}
          style={styles.chevron}
        />
      </Pressable>

      <View style={showPicker ? styles.pickerVisible : styles.pickerHidden}>
        <DateTimePicker
          value={value}
          mode="date"
          display={Platform.OS === 'ios' ? 'inline' : 'default'}
          onChange={handleChange}
          minimumDate={minimumDate}
          maximumDate={maximumDate}
          themeVariant="light"
          style={styles.picker}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 6,
    marginBottom: Spacing.xs,
  },
  label: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
  },
  pressable: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: BorderRadius.sm,
    paddingHorizontal: Spacing.sm,
    minHeight: 48,
  },
  valueText: {
    ...Typography.body,
    color: Colors.textPrimary,
    flex: 1,
  },
  chevron: {
    marginLeft: 'auto',
  },
  pickerVisible: {
    height: 340,
    overflow: 'hidden',
  },
  pickerHidden: {
    height: 0,
    overflow: 'hidden',
  },
  picker: {
    height: 340,
  },
});
