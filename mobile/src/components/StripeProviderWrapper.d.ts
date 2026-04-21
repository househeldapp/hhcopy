import type React from 'react';

interface Props {
  publishableKey: string;
  merchantIdentifier?: string;
  children: React.ReactNode;
}

export function StripeProviderWrapper(props: Props): React.ReactElement;
