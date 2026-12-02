import { Children, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { usePalette } from '@/lib/palette';

import { Card } from './card';
import { Icon, type IconName } from './icon';

/** A titled white card of rows with an optional footer note (settings-style). */
export function ListSection({ title, footer, children }: { title?: string; footer?: ReactNode; children: ReactNode }) {
  const rows = Children.toArray(children).filter(Boolean);
  return (
    <View className="gap-2">
      {title && <Text className="px-6 text-sm font-semibold text-muted">{title}</Text>}
      <Card className="mx-5 overflow-hidden">
        {rows.map((row, i) => (
          <View key={i} className={i === 0 ? '' : 'border-t border-neutral-100 dark:border-neutral-800'}>
            {row}
          </View>
        ))}
      </Card>
      {footer && <Text className="px-6 text-xs leading-5 text-muted">{footer}</Text>}
    </View>
  );
}

function RowIcon({ icon, color }: { icon: IconName; color: string }) {
  return (
    <View className="h-9 w-9 items-center justify-center rounded-xl" style={{ backgroundColor: `${color}1a` }}>
      <Icon name={icon} size={20} color={color} />
    </View>
  );
}

type RowBase = { icon?: IconName; iconColor?: string; label: string };

/** Tappable row: icon · label · value · chevron. */
export function NavRow({
  icon,
  iconColor,
  label,
  value,
  onPress,
  disabled,
  destructive,
}: RowBase & { value?: string; onPress: () => void; disabled?: boolean; destructive?: boolean }) {
  const colors = usePalette();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      className="min-h-14 flex-row items-center gap-3 px-4 py-3 active:bg-neutral-50 dark:active:bg-neutral-800"
      style={{ opacity: disabled ? 0.45 : 1 }}>
      {icon && <RowIcon icon={icon} color={destructive ? '#e11d48' : (iconColor ?? colors.brand)} />}
      <Text
        className={`flex-1 text-base ${destructive ? 'font-semibold text-expense' : 'text-ink dark:text-neutral-100'}`}
        numberOfLines={1}>
        {label}
      </Text>
      {value !== undefined && (
        <Text className="max-w-[55%] text-sm text-muted" numberOfLines={1}>
          {value}
        </Text>
      )}
      {!destructive && <Icon name="chevron_right" size={20} color={colors.textMuted} />}
    </Pressable>
  );
}

/** Row with a switch. */
export function ToggleRow({
  icon,
  iconColor,
  label,
  detail,
  value,
  onChange,
}: RowBase & { detail?: string; value: boolean; onChange: (v: boolean) => void }) {
  const colors = usePalette();
  return (
    <View className="min-h-14 flex-row items-center gap-3 px-4 py-2">
      {icon && <RowIcon icon={icon} color={iconColor ?? colors.brand} />}
      <View className="flex-1">
        <Text className="text-base text-ink dark:text-neutral-100">{label}</Text>
        {detail && <Text className="text-xs text-muted">{detail}</Text>}
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{ true: colors.brandFill, false: colors.switchOff }}
        thumbColor="#ffffff"
      />
    </View>
  );
}

/** Read-only row: label · value. */
export function InfoRow({ icon, iconColor, label, value }: RowBase & { value: string }) {
  const colors = usePalette();
  return (
    <View className="min-h-14 flex-row items-center gap-3 px-4 py-3">
      {icon && <RowIcon icon={icon} color={iconColor ?? colors.brand} />}
      <Text className="text-base text-ink dark:text-neutral-100">{label}</Text>
      <Text className="flex-1 text-right text-sm text-muted" numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

/** Bottom sheet with a list of options; the current one is ticked. */
export function ChoiceSheet<T extends string | number>({
  visible,
  title,
  options,
  value,
  onSelect,
  onClose,
}: {
  visible: boolean;
  title: string;
  options: { value: T; label: string }[];
  value: T;
  onSelect: (v: T) => void;
  onClose: () => void;
}) {
  const colors = usePalette();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable className="flex-1 bg-black/40" onPress={onClose} accessibilityLabel="Close" />
      <View className="max-h-[70%] rounded-t-[28px] bg-white dark:bg-neutral-900">
        <SafeAreaView edges={['bottom']}>
          <View className="items-center pt-3">
            <View className="h-1.5 w-10 rounded-full bg-neutral-300 dark:bg-neutral-700" />
          </View>
          <Text className="px-6 pb-2 pt-4 text-lg font-bold text-ink dark:text-neutral-50">{title}</Text>
          <ScrollView contentContainerClassName="pb-4">
            {options.map((o) => {
              const on = o.value === value;
              return (
                <Pressable
                  key={String(o.value)}
                  onPress={() => {
                    onSelect(o.value);
                    onClose();
                  }}
                  className={`mx-3 flex-row items-center rounded-2xl px-4 py-3.5 ${on ? 'bg-brand-soft dark:bg-brand/25' : 'active:bg-neutral-50'}`}>
                  <Text className={`flex-1 text-base ${on ? 'font-semibold text-brand' : 'text-ink dark:text-neutral-100'}`}>
                    {o.label}
                  </Text>
                  {on && <Icon name="check" size={20} color={colors.brand} />}
                </Pressable>
              );
            })}
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}
