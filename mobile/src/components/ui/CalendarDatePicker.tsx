import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, Pressable, StyleSheet, Platform, LayoutAnimation } from 'react-native';
import DateTimePicker, { DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius } from '../../constants';

interface CalendarDatePickerProps {
  // Null indicates "no date selected yet" — the trigger shows the
  // placeholder text instead of a formatted date. Picking a date in
  // the native picker resolves value to a real Date via onChange.
  value: Date | null;
  onChange: (date: Date) => void;
  label: string;
  // Shown in the trigger when value is null. Defaults to "Select date".
  placeholder?: string;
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
  placeholder = 'Select date',
  minimumDate,
  maximumDate,
  style,
}: CalendarDatePickerProps) {
  const [showPicker, setShowPicker] = useState(false);

  // ANDROID PICKER LIFECYCLE — see the long note in DateWheelPicker.tsx; this
  // component has the identical problem. In short:
  // @react-native-community/datetimepicker renders a real inline view on iOS
  // (which the zero-height wrapper below genuinely clips) but `return null`s
  // on Android and launches a MODAL DIALOG from a useEffect keyed on
  // [onChange, value, mode]. So on Android mounting IS opening, and an
  // unstable onChange identity re-enters DateTimePickerAndroid.open().
  //
  // Every call site passes an inline arrow, so useCallback([onChange]) would
  // churn anyway — latch the handler in a ref and keep a stable callback.
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });

  const handleChange = useCallback((_event: DateTimePickerEvent, date?: Date) => {
    if (Platform.OS === 'android') {
      setShowPicker(false);
    }
    if (date) {
      onChangeRef.current(date);
    }
  }, []);

  // The native picker / web input both need a launching Date even when
  // no selection has been made; today is the sensible default.
  const launchDate = value ?? new Date();

  // @react-native-community/datetimepicker has no usable web build — it
  // renders as empty space. Fall back to a native <input type="date"> on web.
  if (Platform.OS === 'web') {
    const iso = value !== null && !isNaN(value.getTime()) ? value.toISOString().slice(0, 10) : '';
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
            placeholder={placeholder}
            onChange={(e: { target: { value: string } }) => {
              const v = e.target.value;
              if (!v) return;
              const [y, m, d] = v.split('-').map(Number);
              const next = new Date(launchDate);
              next.setFullYear(y, m - 1, d);
              onChange(next);
            }}
            style={webInputStyle}
          />
        </View>
      </View>
    );
  }

  // Built once so both platform placements below share one prop list. Element
  // creation has no side effects — on Android the dialog opens when this is
  // MOUNTED, not when it is constructed.
  const picker = (
    <DateTimePicker
      value={launchDate}
      mode="date"
      display={Platform.OS === 'ios' ? 'inline' : 'default'}
      onChange={handleChange}
      minimumDate={minimumDate}
      maximumDate={maximumDate}
      themeVariant="light"
      style={styles.picker}
    />
  );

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
        <Text style={[styles.valueText, value === null && styles.placeholderText]}>
          {value === null ? placeholder : formatDate(value)}
        </Text>
        <Ionicons
          name={showPicker ? 'chevron-up' : 'chevron-down'}
          size={16}
          color={Colors.textTertiary}
          style={styles.chevron}
        />
      </Pressable>

      {/* One element, two placements — never duplicate the prop list, or the
          platforms drift. */}
      {Platform.OS === 'android' ? (
        // Mounting opens the dialog, so the mount itself is the gate. No
        // sizing wrapper: on Android it would clip nothing and leave a
        // phantom 340pt gap in the form behind the modal.
        showPicker ? (
          picker
        ) : null
      ) : (
        <View style={showPicker ? styles.pickerVisible : styles.pickerHidden}>{picker}</View>
      )}
    </View>
  );
}

const webInputStyle = {
  flex: 1,
  fontSize: 15,
  color: Colors.webInputInk,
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
  placeholderText: {
    color: Colors.textTertiary,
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
