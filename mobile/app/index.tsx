import { useEffect } from 'react';
import { View, Image, ActivityIndicator, StyleSheet } from 'react-native';
import { Redirect, Href } from 'expo-router';
import { useAuthStore } from '../src/stores';
import { Colors } from '../src/constants';

export default function Index() {
  const { isAuthenticated, loading, checkStoredAuth } = useAuthStore();

  useEffect(() => {
    checkStoredAuth();
  }, []);

  if (loading) {
    return (
      <View style={styles.container}>
        <Image
          source={require('../assets/images/househeld-logo-white.png')}
          style={styles.logo}
          resizeMode="contain"
        />
        <ActivityIndicator size="large" color={Colors.primary} style={styles.loader} />
      </View>
    );
  }

  if (isAuthenticated) {
    return <Redirect href={'/profile-select' as Href} />;
  }

  return <Redirect href="/(auth)/login" />;
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.background,
  },
  logo: {
    width: 120,
    height: 120,
    tintColor: Colors.textPrimary,
  },
  loader: {
    marginTop: 24,
  },
});
