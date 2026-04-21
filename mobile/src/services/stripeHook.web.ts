export interface UseStripeVpc {
  initPaymentSheet: (opts: {
    merchantDisplayName: string;
    paymentIntentClientSecret: string;
    allowsDelayedPaymentMethods: boolean;
    returnURL: string;
  }) => Promise<{ error?: { message: string } }>;
  presentPaymentSheet: () => Promise<{ error?: { message: string; code?: string } }>;
}

// Web stub — Stripe React Native is native-only. The VPC verification screen
// renders a "continue on mobile" message when Platform.OS === 'web'.
export function useStripeVpc(): UseStripeVpc {
  return {
    initPaymentSheet: async () => ({
      error: {
        message: 'Stripe PaymentSheet is not available on web. Use the iOS or Android app.',
      },
    }),
    presentPaymentSheet: async () => ({
      error: {
        message: 'Stripe PaymentSheet is not available on web. Use the iOS or Android app.',
      },
    }),
  };
}
