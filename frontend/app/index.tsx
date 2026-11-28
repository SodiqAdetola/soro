// The start screen is the course (T059 replaces the T038 placeholder).
import { Redirect } from 'expo-router';

export default function Index() {
  return <Redirect href="/course" />;
}
