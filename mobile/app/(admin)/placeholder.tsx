import { View, Text, StyleSheet } from 'react-native';

export default function AdminPlaceholder() {
  return (
    <View style={styles.container}>
      <Text style={styles.text}>Admin Placeholder</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  text: {
    fontSize: 18,
  },
});
