/**
 * Global test setup — mocks native modules that have no JS implementation
 * in the jest environment. Each mock factory is lazy (only runs when a test
 * actually imports the module), so tests that don't touch these stay clean.
 *
 * AsyncStorage is intentionally NOT mocked — this app uses expo-secure-store
 * + localStorage (web), not @react-native-async-storage.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

// ★ No @stripe/stripe-react-native mock: the package is no longer a
// dependency. It was removed from the binary for the Apple 3.1.1 / 1.3
// resubmission — nothing in the app used it (the $1 charge is a browser
// link-out to hosted Stripe Checkout; the PaymentSheet went with the $0.50 VPC
// flow), but its pods stayed linked and StripeFinancialConnections'
// PrivacyInfo.xcprivacy declares NSPrivacyCollectedDataTypePaymentInfo, which
// Apple aggregates into the app's privacy report. Mocking an uninstalled
// module throws, so the stub is deleted rather than left behind. The wall test
// in __tests__/services/telemetry.test.ts fails CI if either SDK returns.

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

// ★ Telemetry choke-point mock — replaces the old @sentry/react-native stub.
// The SDK is no longer a dependency (see src/services/telemetry.ts for why it
// was removed from the binary), and mocking an uninstalled module throws in
// jest. This mocks the module the app actually imports, which is the correct
// level: telemetry.ts has always been the only permitted import site, so tests
// assert the breadcrumb/capture CONTRACT rather than a vendor's API.
// __tests__/services/telemetry.test.ts uses jest.requireActual to test the
// real shim, so it is unaffected by this.
jest.mock('./src/services/telemetry', () => ({
  __esModule: true,
  addBreadcrumb: jest.fn(),
  captureException: jest.fn(),
  captureMessage: jest.fn(),
  initTelemetry: jest.fn(),
  telemetryEnabled: jest.fn(() => false),
  wrapRoot: jest.fn((c: unknown) => c),
}));

// axios — its fetch adapter crashes on jest's expo-streams polyfill
// ("Cannot cancel a stream that already has a reader") the moment
// src/services/api.ts imports it. Stub a no-op instance (with the
// interceptor + verb surface api.ts wires up at module load) so any
// test that transitively imports the stores/api can mount.
jest.mock('axios', () => {
  const instance = {
    interceptors: {
      request: { use: jest.fn() },
      response: { use: jest.fn() },
    },
    get: jest.fn(() => Promise.resolve({ data: {} })),
    post: jest.fn(() => Promise.resolve({ data: {} })),
    put: jest.fn(() => Promise.resolve({ data: {} })),
    patch: jest.fn(() => Promise.resolve({ data: {} })),
    delete: jest.fn(() => Promise.resolve({ data: {} })),
    defaults: { headers: { common: {} } },
  };
  const mockAxios = {
    create: () => instance,
    post: jest.fn(() => Promise.resolve({ data: {} })),
    isAxiosError: () => false,
  };
  return { __esModule: true, default: mockAxios, isAxiosError: () => false };
});

// react-native-reanimated + react-native-draggable-flatlist — both pull
// the Worklets native module, which isn't initialized in jest. The setup
// chore editor imports the chores barrel (→ RotationOrderList →
// draggable-flatlist), so stub them; the animated welcome hero imports
// reanimated directly. Reanimated 4's bundled `/mock` eagerly initializes the
// Worklets native module and throws under jest, so we hand-roll a lightweight
// mock: Animated.* render as plain RN hosts, the worklet hooks return their
// initial/target values synchronously, and Easing is a no-op proxy. Enough to
// render + assert structure/a11y without the native bridge (motion itself is
// verified on-device).
jest.mock('react-native-reanimated', () => {
  const { View, Text, ScrollView, Image } = jest.requireActual('react-native');
  const passthrough = (value: any) => value;
  const easingProxy = new Proxy(
    {},
    {
      get: () => () => () => 0,
    }
  );
  const AnimatedComponents = {
    View,
    Text,
    ScrollView,
    Image,
    createAnimatedComponent: (c: unknown) => c,
  };
  return {
    __esModule: true,
    default: AnimatedComponents,
    ...AnimatedComponents,
    useSharedValue: (initial: any) => ({ value: initial }),
    useAnimatedStyle: (factory: () => any) => {
      try {
        return factory();
      } catch {
        return {};
      }
    },
    withTiming: passthrough,
    withSpring: passthrough,
    withDelay: (_delay: number, value: any) => value,
    withRepeat: passthrough,
    withSequence: (...args: any[]) => args[args.length - 1],
    cancelAnimation: () => {},
    runOnJS: (fn: any) => fn,
    runOnUI: (fn: any) => fn,
    Easing: easingProxy,
    ReduceMotion: { System: 'system', Always: 'always', Never: 'never' },
  };
});
jest.mock('react-native-draggable-flatlist', () => {
  const passthrough = ({ children }: any) => children;
  return {
    __esModule: true,
    default: () => null,
    ScaleDecorator: passthrough,
    ShadowDecorator: passthrough,
    OpacityDecorator: passthrough,
    NestableScrollContainer: passthrough,
    NestableDraggableFlatList: () => null,
  };
});

// react-native-safe-area-context — render SafeAreaView/Provider as plain
// passthroughs and return zero insets. RNModal spins up a separate native
// window whose SafeAreaInsetsContext doesn't resolve in jsdom, so the real
// provider would hang on first measure. Keeps the setup-editor modals
// (wrapped in PortalSafeModal → SafeAreaProvider) renderable in tests.
jest.mock('react-native-safe-area-context', () => {
  const actual = jest.requireActual('react-native-safe-area-context');
  const ReactNative = jest.requireActual('react-native');
  return {
    ...actual,
    SafeAreaProvider: ({ children }: any) => children,
    SafeAreaView: ReactNative.View,
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  };
});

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
  // Group layouts must read query params with the GLOBAL hook — their Route
  // node carries React Navigation's nested { screen, params } payload, so the
  // local hook never sees a flattened query (see (admin)/_layout.tsx).
  useGlobalSearchParams: () => ({}),
  useSegments: () => [],
  usePathname: () => '/',
  useFocusEffect: jest.fn(),
  // No parent navigator by default; tests that need one mock it locally.
  useNavigation: () => ({ addListener: jest.fn(() => jest.fn()), getParent: () => undefined }),
  Link: (props: any) => props.children,
  Redirect: () => null,
  Stack: Object.assign(() => null, { Screen: () => null }),
  Tabs: Object.assign(() => null, { Screen: () => null }),
}));
