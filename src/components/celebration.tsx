import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useMemo, useState } from 'react';
import { Modal, Text, useWindowDimensions, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { listLoggedDates } from '@/db/daily-repo';
import { listGoals } from '@/db/goals-repo';
import { listInvestments } from '@/db/investments-repo';
import { getSetting, setSetting } from '@/db/repo';
import { useQuery } from '@/db/store';
import { KIND_INFO } from '@/domain/investments';
import { findMilestones, unseen, type Milestone } from '@/domain/milestones';
import { computeStreak } from '@/domain/streak';
import { useCurrency } from '@/hooks/use-currency';
import { toISODate } from '@/lib/dates';
import { formatMoney } from '@/lib/money';

import { AppButton } from './button';

const SEEN_KEY = 'celebrated';
/** Deterministic pseudo-random in [0, 1) — keeps render pure. */
function rand(i: number, k: number) {
  const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

const COLORS = ['#7c3aed', '#db2777', '#d97706', '#2563eb', '#16a34a', '#f97316'];

function parseSeen(raw: string | null): string[] {
  try {
    const v = JSON.parse(raw ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Watches the data and pops a celebration the first time a milestone is reached. */
export function CelebrationHost() {
  const db = useSQLiteContext();
  const currency = useCurrency();
  const today = toISODate(new Date());
  const { data } = useQuery(`milestones:${today}:${currency}`, async (d) => {
    const [goals, investments, dates, seen] = await Promise.all([
      listGoals(d),
      listInvestments(d),
      listLoggedDates(d),
      getSetting(d, SEEN_KEY),
    ]);
    const all = findMilestones({
      today,
      fmt: (m) => formatMoney(m, currency),
      goals: goals.map((g) => ({ id: g.id, name: g.name, emoji: g.emoji, target: g.target, saved: g.saved })),
      investments: investments.map((i) => ({
        id: i.id,
        name: i.name,
        emoji: KIND_INFO[i.kind].emoji,
        matured: i.summary.matured,
        value: i.summary.value,
        gain: i.summary.gain,
      })),
      streak: computeStreak(dates, today),
    });
    return { pending: unseen(all, parseSeen(seen)), seen: parseSeen(seen) };
  });
  const [dismissed, setDismissed] = useState<string[]>([]);

  const current = data?.pending.find((m) => !dismissed.includes(m.id)) ?? null;

  async function close(m: Milestone) {
    setDismissed((d) => [...d, m.id]);
    const latest = parseSeen(await getSetting(db, SEEN_KEY));
    await setSetting(db, SEEN_KEY, JSON.stringify([...new Set([...latest, m.id])].slice(-200)));
  }

  if (!current) return null;
  return <Celebration key={current.id} milestone={current} onClose={() => close(current)} />;
}

export function Celebration({ milestone, onClose }: { milestone: Milestone; onClose: () => void }) {
  const reduceMotion = useReducedMotion();
  const scale = useSharedValue(reduceMotion ? 1 : 0.85);
  const opacity = useSharedValue(reduceMotion ? 1 : 0);

  useEffect(() => {
    scale.value = withSpring(1, { damping: 12, stiffness: 160 });
    opacity.value = withTiming(1, { duration: 200 });
  }, [scale, opacity]);

  const cardStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }], opacity: opacity.value }));

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View className="flex-1 items-center justify-center bg-black/45 px-8">
        {!reduceMotion && <Confetti />}
        <Animated.View
          style={[cardStyle, { boxShadow: '0px 12px 40px rgba(24,24,27,0.25)' }]}
          className="w-full items-center gap-3 rounded-[32px] bg-white p-7 dark:bg-neutral-900"
          accessibilityRole="alert"
          accessibilityLabel={`${milestone.title}. ${milestone.message}`}>
          <View className="h-24 w-24 items-center justify-center rounded-full bg-brand-soft dark:bg-brand/25">
            <Text className="text-5xl">{milestone.emoji}</Text>
          </View>
          <Text className="text-center text-2xl font-bold text-ink dark:text-neutral-50">{milestone.title}</Text>
          <Text className="text-center text-base leading-6 text-muted">{milestone.message}</Text>
          <AppButton label="Yay! 🎉" onPress={onClose} className="mt-2 w-full" />
        </Animated.View>
      </View>
    </Modal>
  );
}

/** A one-shot burst of falling confetti. */
function Confetti({ count = 44 }: { count?: number }) {
  const { width, height } = useWindowDimensions();
  const pieces = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => ({
        x: rand(i, 1) * width,
        drift: (rand(i, 2) - 0.5) * 120,
        delay: rand(i, 3) * 500,
        duration: 2200 + rand(i, 4) * 1400,
        spin: (rand(i, 5) > 0.5 ? 1 : -1) * (360 + rand(i, 6) * 540),
        color: COLORS[i % COLORS.length],
        w: 6 + rand(i, 7) * 6,
        h: 10 + rand(i, 8) * 8,
        round: rand(i, 9) > 0.7,
      })),
    [count, width]
  );
  return (
    <View pointerEvents="none" className="absolute inset-0">
      {pieces.map((p, i) => (
        <Piece key={i} {...p} fall={height + 40} />
      ))}
    </View>
  );
}

function Piece({
  x,
  drift,
  delay,
  duration,
  spin,
  color,
  w,
  h,
  round,
  fall,
}: {
  x: number;
  drift: number;
  delay: number;
  duration: number;
  spin: number;
  color: string;
  w: number;
  h: number;
  round: boolean;
  fall: number;
}) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withDelay(delay, withTiming(1, { duration, easing: Easing.in(Easing.quad) }));
  }, [t, delay, duration]);
  const style = useAnimatedStyle(() => ({
    opacity: t.value < 0.85 ? 1 : (1 - t.value) / 0.15,
    transform: [
      { translateY: -30 + t.value * fall },
      { translateX: Math.sin(t.value * Math.PI * 2) * (drift / 2) + t.value * drift },
      { rotate: `${t.value * spin}deg` },
    ],
  }));
  return (
    <Animated.View
      style={[
        style,
        { position: 'absolute', left: x, top: 0, width: w, height: round ? w : h, borderRadius: round ? w / 2 : 2, backgroundColor: color },
      ]}
    />
  );
}
