import React from 'react';
import { Platform } from 'react-native';

/**
 * Stripe React Native imports RN internals that fail to bundle on web.
 * We guard the real provider behind a native-only import so the web bundle
 * stays clean. Web-side VPC payment UI, if ever needed, would use Stripe.js
 * directly — out of scope here.
 */

interface Props {
  publishableKey: string;
  merchantIdentifier?: string;
  children: React.ReactNode;
}

let NativeStripeProvider: React.ComponentType<Props> | null = null;
if (Platform.OS !== 'web') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  NativeStripeProvider = require('@stripe/stripe-react-native').StripeProvider;
}

export function StripeProviderWrapper({ children, publishableKey, merchantIdentifier }: Props) {
  if (Platform.OS === 'web' || !NativeStripeProvider) {
    return <>{children}</>;
  }
  return (
    <NativeStripeProvider
      publishableKey={publishableKey}
      merchantIdentifier={merchantIdentifier}
    >
      {children}
    </NativeStripeProvider>
  );
}
