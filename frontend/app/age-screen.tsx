// The neutral age screen (T088; FR-044; research A10; quickstart 1 and 2). It asks for a date of
// birth without revealing the cutoff. The date stays in this component's state only: the band is
// computed on the device and only the result is written to `age_screen`. A blocked learner sees
// a neutral message, and a stored block is shown again on every launch with no form to retry
// (spec Assumptions "Age screen block"). The root layout's AgeGate shows this screen before any
// other; the route exists for deep links and returns to the start once admitted.
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useDb } from '../src/db/context.tsx';
import { useT } from '../src/i18n/index.ts';
import {
  deviceCountry,
  evaluateAge,
  isPlausible,
  loadAgeResult,
  parseDob,
  saveAgeResult,
} from '../src/identity/age.ts';
import { Button } from '../src/ui/Button.tsx';
import { Screen } from '../src/ui/Screen.tsx';
import { Text } from '../src/ui/Text.tsx';
import { TextField } from '../src/ui/TextField.tsx';
import { useStyles, type Theme } from '../src/ui/theme.tsx';

type Phase = 'loading' | 'form' | 'blocked' | 'admitted';

export function AgeScreen({
  country,
  today = () => new Date(),
  onAdmitted,
}: {
  country: string | null;
  today?: () => Date;
  onAdmitted: () => void;
}) {
  const t = useT();
  const db = useDb();
  const styles = useStyles(makeStyles);
  const [phase, setPhase] = useState<Phase>('loading');
  const [day, setDay] = useState('');
  const [month, setMonth] = useState('');
  const [year, setYear] = useState('');
  const [invalid, setInvalid] = useState(false);

  useEffect(() => {
    let live = true;
    void loadAgeResult(db).then((r) => {
      if (!live) return;
      if (r?.admitted) {
        setPhase('admitted');
        onAdmitted();
      } else setPhase(r ? 'blocked' : 'form');
    });
    return () => {
      live = false;
    };
  }, [db, onAdmitted]);

  const submit = async () => {
    const now = today();
    const dob = parseDob({ day, month, year });
    if (dob === 'invalid' || !isPlausible(dob, now)) {
      setInvalid(true);
      return;
    }
    const result = evaluateAge(dob, now, country);
    await saveAgeResult(db, result, now);
    // The date of birth is dropped as soon as the result is saved.
    setDay('');
    setMonth('');
    setYear('');
    if (result.admitted) {
      setPhase('admitted');
      onAdmitted();
    } else setPhase('blocked');
  };

  if (phase === 'loading' || phase === 'admitted')
    return <Screen testID="age-screen">{null}</Screen>;

  if (phase === 'blocked') {
    return (
      <Screen testID="age-screen">
        <View style={styles.centre} testID="age-blocked" accessible accessibilityRole="summary">
          <Text variant="displayL" accessibilityRole="header" style={styles.centred}>
            {t('age.blocked.title')}
          </Text>
          <Text color="textMuted" style={styles.centred}>
            {t('age.blocked.body')}
          </Text>
        </View>
      </Screen>
    );
  }

  return (
    <Screen testID="age-screen">
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <Text variant="displayL" accessibilityRole="header">
          {t('age.title')}
        </Text>
        <Text color="textMuted">{t('age.intro')}</Text>
        <View style={styles.row}>
          <TextField
            testID="age-day"
            label={t('age.day')}
            value={day}
            onChange={(v) => {
              setDay(v);
              setInvalid(false);
            }}
            keyboardType="number-pad"
            maxLength={2}
            autoComplete="birthdate-day"
          />
          <TextField
            testID="age-month"
            label={t('age.month')}
            value={month}
            onChange={(v) => {
              setMonth(v);
              setInvalid(false);
            }}
            keyboardType="number-pad"
            maxLength={2}
            autoComplete="birthdate-month"
          />
          <TextField
            testID="age-year"
            label={t('age.year')}
            value={year}
            onChange={(v) => {
              setYear(v);
              setInvalid(false);
            }}
            keyboardType="number-pad"
            maxLength={4}
            autoComplete="birthdate-year"
          />
        </View>
        {invalid && (
          <Text color="incorrect" accessibilityRole="alert" accessibilityLiveRegion="polite">
            {t('age.invalid')}
          </Text>
        )}
        <Button
          testID="age-continue"
          label={t('age.continue')}
          block
          onPress={() => void submit()}
        />
      </ScrollView>
    </Screen>
  );
}

export default function AgeScreenRoute() {
  const router = useRouter();
  return <AgeScreen country={deviceCountry()} onAdmitted={() => router.replace('/')} />;
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    page: { paddingHorizontal: t.space[5], paddingVertical: t.space[6], gap: t.space[5] },
    row: { flexDirection: 'row', gap: t.space[3] },
    centre: { flex: 1, justifyContent: 'center', paddingHorizontal: t.space[5], gap: t.space[4] },
    centred: { textAlign: 'center' },
  });
