import { useStripe as useStripeNative } from '@stripe/stripe-react-native';

export interface UseStripeVpc {
  initPaymentSheet: (opts: {
    merchantDisplayName: string;
    paymentIntentClientSecret: string;
    allowsDelayedPaymentMethods: boolean;
    returnURL: string;
  }) => Promise<{ error?: { message: string } }>;
  presentPaymentSheet: () => Promise<{ error?: { message: string; code?: string } }>;
}

export function useStripeVpc(): UseStripeVpc {
  const stripe = useStripeNative();
  return {
    initPaymentSheet: stripe.initPaymentSheet,
    presentPaymentSheet: stripe.presentPaymentSheet,
  };
}
