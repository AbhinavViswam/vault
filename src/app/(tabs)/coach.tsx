import { Host, TextInput, type TextInputRef } from '@expo/ui';
import { type ComponentRef, useRef, useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useSnapshot } from '@/coach/snapshot';
import { CARD_SHADOW } from '@/components/card';
import { useFloatingBarHeight, useKeyboardVisible } from '@/components/floating-tab-bar';
import { Icon } from '@/components/icon';
import {
  billsComingUp,
  canIBuy,
  detectIntent,
  howAmIDoing,
  mySavings,
  topInsight,
  whereMoneyGoes,
  type Answer,
  type Intent,
  type Snapshot,
  type Tone,
} from '@/domain/insights';
import { parseQuickLog } from '@/domain/quick-parse';
import { useCurrency } from '@/hooks/use-currency';
import { formatMoney } from '@/lib/money';
import { usePalette } from '@/lib/palette';

type Message = { id: number; from: 'me' | 'coach'; lines: string[]; tone?: Tone };

const CHIPS: { label: string; intent: Intent }[] = [
  { label: 'How am I doing?', intent: 'doing' },
  { label: 'Can I buy this?', intent: 'buy' },
  { label: 'My savings', intent: 'savings' },
  { label: 'Where’s my money going?', intent: 'spending' },
  { label: 'Bills coming up', intent: 'bills' },
];

const HELP: Answer = {
  tone: 'neutral',
  lines: [
    'I can answer questions about your own money. Try:',
    '• “How am I doing?”',
    '• “Can I buy shoes for 2000?”',
    '• “My savings” or “Where’s my money going?”',
    '• “When are my bills due?”',
  ],
};

const TONE_BORDER: Record<Tone, string> = {
  good: 'border-income',
  warn: 'border-needs',
  bad: 'border-expense',
  neutral: 'border-brand/40',
};

let nextId = 1;

export default function CoachScreen() {
  const currency = useCurrency();
  const colors = usePalette();
  const { data: snapshot } = useSnapshot();
  const fmt = (minor: number) => formatMoney(minor, currency);

  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const inputRef = useRef<TextInputRef>(null);
  const [text, setText] = useState('');
  const [awaitingPrice, setAwaitingPrice] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);

  function push(...msgs: Omit<Message, 'id'>[]) {
    setMessages((m) => [...m, ...msgs.map((msg) => ({ ...msg, id: nextId++ }))]);
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 50);
  }

  function answerFor(intent: Intent, s: Snapshot, question: string): Answer | null {
    switch (intent) {
      case 'doing':
        return howAmIDoing(s, fmt);
      case 'savings':
        return mySavings(s, fmt);
      case 'spending':
        return whereMoneyGoes(s, fmt);
      case 'bills':
        return billsComingUp(s, fmt);
      case 'buy': {
        const cleaned = question
          .replace(/[?!]/g, ' ')
          .replace(/\b(can|could|should|i|buy|afford|for|a|an|the|rupees)\b/gi, ' ');
        const { amount, note } = parseQuickLog(cleaned);
        if (!amount) {
          setAwaitingPrice(true);
          return { tone: 'neutral', lines: ['What is it and how much does it cost? For example “shoes 2000”.'] };
        }
        setAwaitingPrice(false);
        return canIBuy(s, amount, note, fmt);
      }
      default:
        return HELP;
    }
  }

  function ask(question: string, intent?: Intent) {
    if (!snapshot || !question.trim()) return;
    const resolved = intent ?? (awaitingPrice ? 'buy' : detectIntent(question));
    push({ from: 'me', lines: [question.trim()] });
    const answer = answerFor(resolved, snapshot, intent ? '' : question);
    if (answer) push({ from: 'coach', lines: answer.lines, tone: answer.tone });
  }

  function send() {
    ask(text);
    setText('');
    inputRef.current?.clear();
  }

  const tabBarHeight = useFloatingBarHeight();
  const keyboardVisible = useKeyboardVisible();
  const insight = snapshot ? topInsight(snapshot, fmt) : null;

  return (
    <SafeAreaView edges={['top']} className="flex-1 bg-canvas dark:bg-neutral-950">
      <KeyboardAvoidingView behavior="padding" className="flex-1">
        <View className="flex-row items-center gap-3 px-5 pb-3 pt-4">
          <View className="h-12 w-12 items-center justify-center rounded-2xl bg-brand">
            <Icon name="auto_awesome" size={26} color="#ffffff" />
          </View>
          <View className="flex-1">
            <Text className="text-2xl font-bold text-ink dark:text-neutral-50">Coach</Text>
            <View className="flex-row items-center gap-1">
              <Icon name="lock" size={13} color={colors.textMuted} />
              <Text className="text-xs text-muted">From your own data · offline · private</Text>
            </View>
          </View>
        </View>

        <ScrollView ref={scrollRef} className="flex-1" contentContainerClassName="gap-3 px-5 py-3">
          <Bubble
            from="coach"
            lines={[
              'Hi! I look at your budget, bills, goals and spending to answer money questions.',
              'Tap a question below or type your own.',
            ]}
          />
          {insight && <Bubble from="coach" tone={insight.tone} lines={[`${insight.emoji} ${insight.text}`]} />}
          {messages.map((m) => (
            <Bubble key={m.id} from={m.from} lines={m.lines} tone={m.tone} />
          ))}
        </ScrollView>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          className="max-h-14 flex-grow-0"
          contentContainerClassName="gap-2 px-5 py-2">
          {CHIPS.map((c) => (
            <Pressable
              key={c.label}
              onPress={() => ask(c.label, c.intent)}
              className="rounded-full border border-brand/30 bg-white px-4 py-2 active:bg-brand-soft dark:bg-neutral-900">
              <Text className="text-sm font-semibold text-brand">{c.label}</Text>
            </Pressable>
          ))}
        </ScrollView>

        <View
          className="flex-row items-center gap-2 px-5 pt-1"
          style={{ paddingBottom: keyboardVisible ? 12 : tabBarHeight + 10 }}>
          <View className="flex-1">
            <Host matchContents={{ vertical: true }} style={{ width: '100%' }}>
              <TextInput
                ref={inputRef}
                placeholder={awaitingPrice ? 'e.g. shoes 2000' : 'Ask about your money…'}
                onChangeText={setText}
                onSubmitEditing={send}
                returnKeyType="send"
                style={{ backgroundColor: colors.surface, borderRadius: 24, paddingHorizontal: 16, paddingVertical: 12, width: '100%' }}
                textStyle={{ fontSize: 16, color: colors.text }}
                placeholderTextColor={colors.textMuted}
              />
            </Host>
          </View>
          <Pressable
            onPress={send}
            disabled={!text.trim()}
            accessibilityLabel="Send"
            className={`h-12 w-12 items-center justify-center rounded-full ${text.trim() ? 'bg-brand' : 'bg-neutral-300 dark:bg-neutral-800'}`}>
            <Icon name="arrow_upward" size={24} color="#ffffff" />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Bubble({ from, lines, tone = 'neutral' }: { from: 'me' | 'coach'; lines: string[]; tone?: Tone }) {
  if (from === 'me') {
    return (
      <View className="max-w-[85%] self-end rounded-3xl rounded-br-md bg-brand px-4 py-3">
        <Text className="text-base text-white">{lines.join('\n')}</Text>
      </View>
    );
  }
  return (
    <View
      className={`max-w-[92%] gap-1.5 self-start rounded-3xl rounded-bl-md border-l-4 bg-white px-4 py-3 dark:bg-neutral-900 ${TONE_BORDER[tone]}`}
      style={CARD_SHADOW}>
      {lines.map((l, i) => (
        <Text key={i} className="text-base leading-6 text-ink dark:text-neutral-200" selectable>
          {l}
        </Text>
      ))}
    </View>
  );
}
