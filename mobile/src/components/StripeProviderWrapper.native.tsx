import React from 'react';
import { StripeProvider } from '@stripe/stripe-react-native';

interface Props {
  publishableKey: string;
  merchantIdentifier?: string;
  children: React.ReactNode;
}

export function StripeProviderWrapper({ children, publishableKey, merchantIdentifier }: Props) {
  return (
    <StripeProvider publishableKey={publishableKey} merchantIdentifier={merchantIdentifier}>
      <>{children}</>
    </StripeProvider>
  );
}
