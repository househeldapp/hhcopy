import { View, Text, StyleSheet } from 'react-native';

export default function CreateProfile() {
  return (
    <View style={styles.container}>
      <Text style={styles.text}>Create Profile</Text>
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
