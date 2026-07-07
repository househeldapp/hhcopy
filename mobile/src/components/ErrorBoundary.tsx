import React from 'react';
import { Image, Platform, StyleSheet, View } from 'react-native';
import { captureException } from '../services/telemetry';
import * as Updates from 'expo-updates';

import { Colors, Spacing } from '../constants';
import { Button, Text } from './ui';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

// Root error boundary. Catches render-time throws inside any screen and
// renders a recoverable fallback instead of the React Native red-screen
// (dev) or blank screen (prod). wrapRoot (applied at the default
// export of _layout) handles telemetry for the React tree as a whole;
// this boundary adds an explicit captureException with the React
// componentStack so we get the failing screen in the dashboard, plus a
// user-facing recovery affordance.
//
// "Reload app" calls Updates.reloadAsync — that's the cleanest way to
// reset the JS bundle without losing the user's session (tokens stay in
// secure-store). Falls back to resetting local state if reload isn't
// available (dev, web).
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    captureException(error, {
      contexts: { react: { componentStack: info.componentStack ?? '' } },
      tags: { source: 'ErrorBoundary' },
    });
  }

  handleReload = async (): Promise<void> => {
    // Web: reload the page. Pure state-clear (the prior fallback) leaves
    // the user on the broken screen — if the crash is deterministic
    // they'd see the error reappear instantly. window.location.reload()
    // resets the JS bundle entirely.
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined') {
        window.location.reload();
        return;
      }
      // SSR or non-window context — fall through to state clear.
      this.setState({ hasError: false, error: null });
      return;
    }
    try {
      await Updates.reloadAsync();
    } catch {
      // Updates.reloadAsync isn't available in dev clients without the
      // updates runtime. Best-effort fallback: clear the error state so
      // the user can try interacting again.
      this.setState({ hasError: false, error: null });
    }
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }
    return (
      <View style={styles.container}>
        <Image
          source={require('../../assets/images/househeld-logo-white.png')}
          style={styles.logo}
          resizeMode="contain"
        />
        <Text variant="h2" style={styles.title}>
          Something went wrong
        </Text>
        <Text variant="body" color={Colors.textSecondary} style={styles.body}>
          The app hit an unexpected error. Reload to try again. If this keeps happening, get in
          touch.
        </Text>
        {__DEV__ && this.state.error ? (
          <Text variant="caption" color={Colors.error} style={styles.devDetail}>
            {this.state.error.name}: {this.state.error.message}
          </Text>
        ) : null}
        <Button title="Reload app" variant="primary" onPress={this.handleReload} />
      </View>
    );
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  logo: {
    width: 96,
    height: 96,
    tintColor: Colors.textPrimary,
  },
  title: {
    textAlign: 'center',
  },
  body: {
    textAlign: 'center',
    marginBottom: Spacing.sm,
  },
  devDetail: {
    textAlign: 'center',
    fontFamily: 'Menlo',
  },
});
