// Type shim for platform-specific implementations (stripeHook.native.ts, stripeHook.web.ts).
// Metro picks the right runtime file per platform; TS uses this for imports.

export interface UseStripeVpc {
  initPaymentSheet: (opts: {
    merchantDisplayName: string;
    paymentIntentClientSecret: string;
    allowsDelayedPaymentMethods: boolean;
    returnURL: string;
  }) => Promise<{ error?: { message: string } }>;
  presentPaymentSheet: () => Promise<{ error?: { message: string; code?: string } }>;
}

export function useStripeVpc(): UseStripeVpc;
