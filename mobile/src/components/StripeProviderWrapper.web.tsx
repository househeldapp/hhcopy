import React from 'react';

// Web stub — Stripe React Native is native-only. VPC flow is shown as
// "open on device" on web.
interface Props {
  publishableKey: string;
  merchantIdentifier?: string;
  children: React.ReactNode;
}

export function StripeProviderWrapper({ children }: Props) {
  return <>{children}</>;
}
