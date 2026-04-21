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

  // @react-native-community/datetimepicker has no usable web build — it
  // renders as empty space. Fall back to a native <input type="date"> on web.
  if (Platform.OS === 'web') {
    const iso = !isNaN(value.getTime()) ? value.toISOString().slice(0, 10) : '';
    const minIso = minimumDate ? minimumDate.toISOString().slice(0, 10) : undefined;
    const maxIso = maximumDate ? maximumDate.toISOString().slice(0, 10) : undefined;
    return (
      <View style={[styles.container, style]}>
        <Text style={styles.label}>{label}</Text>
        <View style={styles.pressable}>
          <Ionicons name="calendar-outline" size={20} color={Colors.textSecondary} />
          <input
            type="date"
            value={iso}
            min={minIso}
            max={maxIso}
            onChange={(e: { target: { value: string } }) => {
              const v = e.target.value;
              if (!v) return;
              const [y, m, d] = v.split('-').map(Number);
              const next = new Date(value);
              next.setFullYear(y, m - 1, d);
              onChange(next);
            }}
            style={webInputStyle}
          />
        </View>
      </View>
    );
  }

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

const webInputStyle = {
  flex: 1,
  fontSize: 15,
  color: '#111',
  border: 'none',
  outline: 'none',
  background: 'transparent',
  fontFamily: 'inherit',
  padding: 0,
} as const;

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
