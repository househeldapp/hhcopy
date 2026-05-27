/**
 * Global test setup — mocks native modules that have no JS implementation
 * in the jest environment. Each mock factory is lazy (only runs when a test
 * actually imports the module), so tests that don't touch these stay clean.
 *
 * AsyncStorage is intentionally NOT mocked — this app uses expo-secure-store
 * + localStorage (web), not @react-native-async-storage.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

// Stripe — avoid the native bridge. Provider passes children through;
// hooks return jest.fn()s so payment flows can be asserted without a device.
jest.mock('@stripe/stripe-react-native', () => ({
  StripeProvider: (props: any) => props.children,
  useStripe: () => ({
    initPaymentSheet: jest.fn(() => Promise.resolve({ error: undefined })),
    presentPaymentSheet: jest.fn(() => Promise.resolve({ error: undefined })),
  }),
  useConfirmPayment: () => ({ confirmPayment: jest.fn(), loading: false }),
  CardField: () => null,
}));

// expo-secure-store — in-memory no-ops; tests that need persistence can
// override per-test with jest.spyOn.
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(() => Promise.resolve(null)),
  setItemAsync: jest.fn(() => Promise.resolve()),
  deleteItemAsync: jest.fn(() => Promise.resolve()),
}));

// expo-notifications — permission + token APIs resolve to granted/test values.
jest.mock('expo-notifications', () => ({
  getPermissionsAsync: jest.fn(() => Promise.resolve({ status: 'granted' })),
  requestPermissionsAsync: jest.fn(() => Promise.resolve({ status: 'granted' })),
  getExpoPushTokenAsync: jest.fn(() => Promise.resolve({ data: 'ExponentPushToken[test-token]' })),
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(() => Promise.resolve()),
  addNotificationReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
}));

// expo-router — light navigation mock. Screens under test can read these
// and assert push/replace/back were called.
jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    navigate: jest.fn(),
    setParams: jest.fn(),
  }),
  useLocalSearchParams: () => ({}),
  useSegments: () => [],
  usePathname: () => '/',
  useFocusEffect: jest.fn(),
  Link: (props: any) => props.children,
  Redirect: () => null,
  Stack: Object.assign(() => null, { Screen: () => null }),
  Tabs: Object.assign(() => null, { Screen: () => null }),
}));
