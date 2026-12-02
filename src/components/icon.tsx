import { SymbolView, type AndroidSymbol } from 'expo-symbols';
import type { StyleProp, ViewStyle } from 'react-native';

export type IconName = AndroidSymbol;

/** Material Symbols icon (bundled font, works offline). */
export function Icon({
  name,
  size = 22,
  color,
  style,
}: {
  name: IconName;
  size?: number;
  color: string;
  style?: StyleProp<ViewStyle>;
}) {
  return <SymbolView name={{ android: name, web: name }} size={size} tintColor={color} style={style} />;
}
