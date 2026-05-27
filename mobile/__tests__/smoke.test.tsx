/**
 * Infrastructure smoke test — confirms the jest-expo transform pipeline,
 * @testing-library/react-native rendering, and the native-module mocks in
 * jest.setup.ts all work end to end. First test of the suite (PR 1).
 */

import { render, screen } from '@testing-library/react-native';
import { Text, View } from 'react-native';
import * as SecureStore from 'expo-secure-store';

describe('test infrastructure', () => {
  it('runs pure JS logic', () => {
    expect(2 + 2).toBe(4);
  });

  it('renders a React Native component tree', () => {
    render(
      <View>
        <Text>HouseHeld</Text>
      </View>
    );
    expect(screen.getByText('HouseHeld')).toBeTruthy();
  });

  it('has the expo-secure-store mock available', () => {
    // The mocked native module resolves to jest.fn()s, not the native bridge.
    expect(typeof SecureStore.getItemAsync).toBe('function');
  });
});
