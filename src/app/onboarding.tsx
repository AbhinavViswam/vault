import { Host, Picker } from '@expo/ui';
import { type Href, router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { setPaydayDay } from '@/db/plan-repo';
import { setSetting } from '@/db/repo';
import { notifyDataChanged } from '@/db/store';
import { ordinal } from '@/lib/dates';
import { CURRENCIES, DEFAULT_CURRENCY } from '@/lib/money';
import { usePalette } from '@/lib/palette';
import { AppButton } from '@/components/button';

const HOME = '/' as Href;

const DAYS = Array.from({ length: 31 }, (_, i) => i + 1);

export default function OnboardingScreen() {
  const db = useSQLiteContext();
  const colors = usePalette();
  const [step, setStep] = useState<0 | 1>(0);
  const [currency, setCurrency] = useState<string>(DEFAULT_CURRENCY);
  const [payday, setPayday] = useState(1);

  async function finish(planNow: boolean) {
    await setSetting(db, 'currency', currency);
    await setPaydayDay(db, payday);
    await setSetting(db, 'onboarded', '1');
    notifyDataChanged();
    if (planNow) router.replace({ pathname: '/payday', params: { from: 'onboarding' } });
    else router.replace(HOME);
  }

  return (
    <SafeAreaView className="flex-1 bg-neutral-50 p-6 dark:bg-neutral-950">
      {step === 0 ? (
        <View className="flex-1 justify-between">
          <View className="mt-16 gap-4">
            <Text className="text-4xl font-bold text-ink dark:text-neutral-50">Vault</Text>
            <Text className="text-2xl font-semibold leading-8 text-ink dark:text-neutral-50">
              The first 5 minutes after your salary lands decide your whole month.
            </Text>
            <Text className="text-base leading-6 text-muted">
              On payday, Vault splits your salary into Needs, Wants and Savings — savings go aside
              first. Then you live on a simple daily budget.
            </Text>
            <View className="mt-4 gap-3">
              {[
                ['50%', 'Needs', 'rent, groceries, bills', '#d97706'],
                ['30%', 'Wants', 'eating out, shopping, fun', '#db2777'],
                ['20%', 'Savings', 'moved aside on payday', '#2563eb'],
              ].map(([pct, name, desc, color]) => (
                <View key={name} className="flex-row items-center gap-3">
                  <Text className="w-14 text-xl font-bold" style={{ color }}>
                    {pct}
                  </Text>
                  <Text className="text-base text-neutral-800 dark:text-neutral-200">
                    <Text className="font-semibold">{name}</Text> — {desc}
                  </Text>
                </View>
              ))}
            </View>
            <Text className="mt-2 text-sm text-muted">
              Everything stays on your phone. Back up to Google Drive any time.
            </Text>
          </View>
          <AppButton label="Get started" onPress={() => setStep(1)} />
        </View>
      ) : (
        <View className="flex-1 justify-between">
          <View className="mt-16 gap-8">
            <Text className="text-3xl font-bold text-ink dark:text-neutral-50">
              Two quick things
            </Text>

            <View className="gap-2">
              <Text className="text-sm font-semibold uppercase tracking-wide text-muted">
                Currency
              </Text>
              <Host matchContents style={{ alignSelf: 'flex-start' }} seedColor={colors.brand}>
                <Picker selectedValue={currency} onValueChange={setCurrency}>
                  {CURRENCIES.map((c) => (
                    <Picker.Item key={c.code} label={c.label} value={c.code} />
                  ))}
                </Picker>
              </Host>
            </View>

            <View className="gap-2">
              <Text className="text-sm font-semibold uppercase tracking-wide text-muted">
                Which day do you get paid?
              </Text>
              <Host matchContents style={{ alignSelf: 'flex-start' }} seedColor={colors.brand}>
                <Picker selectedValue={payday} onValueChange={setPayday}>
                  {DAYS.map((d) => (
                    <Picker.Item key={d} label={`${ordinal(d)} of the month`} value={d} />
                  ))}
                </Picker>
              </Host>
              <Text className="text-sm text-muted">
                Your budget runs from payday to payday, not 1st to 31st.
              </Text>
            </View>
          </View>

          <View className="gap-3">
            <AppButton label="Plan my salary now" onPress={() => finish(true)} />
            <AppButton variant="text" label="Skip — I'll do it on payday" onPress={() => finish(false)} />
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}
