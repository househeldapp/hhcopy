import React, { useCallback, useEffect, useRef, useState } from 'react';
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
  // Fires the first time the user expands the inline picker. Lets callers
  // gate "user explicitly engaged with the picker" — useful when the
  // default value might already match the user's actual answer (e.g. a
  // kid's birthday matching the placeholder default would otherwise never
  // produce an `onChange` event since the wheel doesn't move). QA-2 #5.
  onOpen?: () => void;
  // Optional placeholder rendered when caller wants to defer showing
  // the formatted value until first interaction. When provided AND the
  // user hasn't engaged yet (showPicker has never been true), this is
  // shown instead of the formatted date. QA-2 #5.
  placeholder?: string;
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
  onOpen,
  placeholder,
}: DateWheelPickerProps) {
  const [showPicker, setShowPicker] = useState(false);
  // Tracks whether the user has expanded the picker at least once. Used
  // to swap the placeholder for the formatted value and to fire onOpen
  // exactly once per mount (QA-2 #5).
  const [hasOpened, setHasOpened] = useState(false);

  // ANDROID PICKER LIFECYCLE — the reason for the ref latch and the
  // conditional mount further down. @react-native-community/datetimepicker
  // ships two different components under one name:
  //
  //   iOS     — renders a real inline native view, which the zero-height
  //             wrapper below genuinely clips. `showPicker` alone drives
  //             visibility, and always has.
  //   Android — `return null`s and launches a MODAL DIALOG from a useEffect
  //             keyed on [onChange, value, mode] (datetimepicker.android.js).
  //             There, mounting IS opening: the wrapper clips nothing, and
  //             every change to the onChange identity re-enters
  //             DateTimePickerAndroid.open().
  //
  // A useCallback keyed on [onChange] would NOT stabilise this — every call
  // site passes an inline arrow, so the dep churns on each parent render.
  // Latch the caller's handler in a ref and hand the picker a permanently
  // stable callback instead. Assigned in an effect rather than during render
  // so the write stays legal under concurrent rendering; useRef's initial
  // value already covers the first render.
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

  const formattedValue = mode === 'date' ? formatDate(value) : formatTime(value);
  // When a placeholder is provided AND the user hasn't engaged yet, show
  // the placeholder instead of the default-value-formatted string. This
  // makes "no input yet" visually distinct from "user picked the default
  // intentionally" (QA-2 #5).
  const displayValue = placeholder && !hasOpened ? placeholder : formattedValue;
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
              color: Colors.webInputInk,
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

  // Built once so both platform placements below share one prop list. Element
  // creation has no side effects — on Android the dialog opens when this is
  // MOUNTED, not when it is constructed.
  const picker = (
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
  );

  return (
    <View style={styles.container}>
      <Text style={styles.label}>{label}</Text>

      <Pressable
        style={styles.pressable}
        onPress={() => {
          LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
          const opening = !showPicker;
          setShowPicker(opening);
          if (opening && !hasOpened) {
            setHasOpened(true);
            onOpen?.();
          }
        }}
      >
        <Ionicons name={iconName} size={20} color={Colors.textSecondary} />
        <Text
          style={[styles.valueText, placeholder && !hasOpened ? styles.valueTextPlaceholder : null]}
        >
          {displayValue}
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
        // phantom 150pt gap in the form behind the modal.
        showPicker ? (
          picker
        ) : null
      ) : (
        <View style={showPicker ? styles.pickerVisible : styles.pickerHidden}>{picker}</View>
      )}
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
  valueTextPlaceholder: {
    color: Colors.textTertiary,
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
