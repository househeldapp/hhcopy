import React, { useState } from 'react';
import { View, Text, Pressable, StyleSheet, Platform, LayoutAnimation } from 'react-native';
import DateTimePicker, { DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius } from '../../constants';

interface DateWheelPickerProps {
  value: Date;
  onChange: (date: Date) => void;
  mode: 'date' | 'time';
  label: string;
  minimumDate?: Date;
  maximumDate?: Date;
}

function formatDate(date: Date): string {
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

function formatTime(date: Date): string {
  return date.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

export function DateWheelPicker({
  value,
  onChange,
  mode,
  label,
  minimumDate,
  maximumDate,
}: DateWheelPickerProps) {
  const [showPicker, setShowPicker] = useState(false);

  const handleChange = (_event: DateTimePickerEvent, date?: Date) => {
    if (Platform.OS === 'android') {
      setShowPicker(false);
    }
    if (date) {
      onChange(date);
    }
  };

  const formattedValue = mode === 'date' ? formatDate(value) : formatTime(value);
  const iconName = mode === 'date' ? 'calendar-outline' : 'time-outline';

  // On web, use a native HTML input — the RN datetimepicker has no usable
  // web build.
  if (Platform.OS === 'web') {
    const minIso = minimumDate ? minimumDate.toISOString().slice(0, 10) : undefined;
    const maxIso = maximumDate ? maximumDate.toISOString().slice(0, 10) : undefined;
    const inputValue =
      mode === 'date'
        ? !isNaN(value.getTime())
          ? value.toISOString().slice(0, 10)
          : ''
        : `${String(value.getHours()).padStart(2, '0')}:${String(value.getMinutes()).padStart(2, '0')}`;
    return (
      <View style={styles.container}>
        <Text style={styles.label}>{label}</Text>
        <View style={styles.pressable}>
          <Ionicons name={iconName} size={20} color={Colors.textSecondary} />
          <input
            type={mode}
            value={inputValue}
            min={minIso}
            max={maxIso}
            onChange={(e: { target: { value: string } }) => {
              const v = e.target.value;
              if (!v) return;
              const next = new Date(value);
              if (mode === 'date') {
                const [y, m, d] = v.split('-').map(Number);
                next.setFullYear(y, m - 1, d);
              } else {
                const [h, mm] = v.split(':').map(Number);
                next.setHours(h, mm, 0, 0);
              }
              onChange(next);
            }}
            style={{
              flex: 1,
              fontSize: 15,
              color: '#111',
              border: 'none',
              outline: 'none',
              background: 'transparent',
              fontFamily: 'inherit',
              padding: 0,
            }}
          />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Text style={styles.label}>{label}</Text>

      <Pressable
        style={styles.pressable}
        onPress={() => {
          LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
          setShowPicker(!showPicker);
        }}
      >
        <Ionicons name={iconName} size={20} color={Colors.textSecondary} />
        <Text style={styles.valueText}>{formattedValue}</Text>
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
          mode={mode}
          display="spinner"
          onChange={handleChange}
          minimumDate={minimumDate}
          maximumDate={maximumDate}
          textColor={Colors.textPrimary}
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
    height: 150,
    overflow: 'hidden',
  },
  pickerHidden: {
    height: 0,
    overflow: 'hidden',
  },
  picker: {
    height: 150,
  },
});
