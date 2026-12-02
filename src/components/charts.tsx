import { useState } from 'react';
import { Pressable, Text, useColorScheme, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';

import { nearestIndex, niceMax } from '@/domain/charts';
import { usePalette } from '@/lib/palette';

const OVER = '#e11d48';

function useWidth(initial = 0) {
  const [width, setWidth] = useState(initial);
  return { width, onLayout: (e: LayoutChangeEvent) => setWidth(Math.round(e.nativeEvent.layout.width)) };
}

// ── Donut: planned split, filled by what's been spent ────────────────

/** Opaque faint version of a hex colour (mixed into the card surface), so overlaps don't darken. */
function tint(hex: string, amount: number, surface: string) {
  const n = parseInt(hex.slice(1), 16);
  const base = parseInt(surface.slice(1), 16);
  const mix = (shift: number) => {
    const c = (n >> shift) & 255;
    const b = (base >> shift) & 255;
    return Math.round(b + (c - b) * amount);
  };
  return `rgb(${mix(16)}, ${mix(8)}, ${mix(0)})`;
}

export type DonutSegment = { key: string; color: string; planned: number; used: number };

function arcPath(cx: number, cy: number, r: number, start: number, end: number) {
  const large = end - start > Math.PI ? 1 : 0;
  const x1 = cx + r * Math.sin(start);
  const y1 = cy - r * Math.cos(start);
  const x2 = cx + r * Math.sin(end);
  const y2 = cy - r * Math.cos(end);
  return `M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2}`;
}

/**
 * Each segment's length is its share of the plan; the solid part is how much of it
 * has been used, the light part what's left.
 */
export function BucketDonut({
  segments,
  size = 148,
  center,
  caption,
}: {
  segments: DonutSegment[];
  size?: number;
  center: string;
  caption: string;
}) {
  const colors = usePalette();
  const dark = useColorScheme() === 'dark';
  const stroke = 16;
  const r = (size - stroke) / 2;
  const c = size / 2;
  const total = segments.reduce((s, x) => s + x.planned, 0) || 1;
  const gap = segments.length > 1 ? 0.06 : 0; // radians between segments
  const arcs = segments.map((s, i) => {
    const before = segments.slice(0, i).reduce((sum, x) => sum + x.planned, 0);
    const angle = (before / total) * Math.PI * 2;
    const sweep = (s.planned / total) * Math.PI * 2;
    const start = angle + gap / 2;
    const end = angle + sweep - gap / 2;
    const usedEnd = start + (end - start) * Math.min(1, s.planned ? s.used / s.planned : 0);
    return { s, start, end, usedEnd };
  });
  return (
    <View style={{ width: size, height: size }} accessibilityLabel={`${center} ${caption}`}>
      <Svg width={size} height={size}>
        {arcs.map(({ s, start, end, usedEnd }) =>
          end > start ? (
            <Path
              key={`${s.key}-track`}
              d={arcPath(c, c, r, start, end)}
              stroke={tint(s.color, dark ? 0.3 : 0.22, colors.surface)}
              strokeWidth={stroke}
              strokeLinecap="butt"
              fill="none"
            />
          ) : null
        )}
        {arcs.map(({ s, start, usedEnd }) =>
          usedEnd > start + 0.01 ? (
            <Path
              key={`${s.key}-used`}
              d={arcPath(c, c, r, start, usedEnd)}
              stroke={s.color}
              strokeWidth={stroke}
              strokeLinecap="round"
              fill="none"
            />
          ) : null
        )}
      </Svg>
      <View className="absolute inset-0 items-center justify-center">
        <Text className="text-xl font-bold tabular-nums text-ink dark:text-neutral-50">{center}</Text>
        <Text className="text-xs text-muted">{caption}</Text>
      </View>
    </View>
  );
}

// ── Daily spend bars against the budget line ──────────────────────────

export function DailyBars({
  days,
  budget,
  format,
  height = 140,
}: {
  days: { date: string; total: number }[];
  budget: number | null;
  format: (minor: number) => string;
  height?: number;
}) {
  const colors = usePalette();
  const { width, onLayout } = useWidth();
  const [selected, setSelected] = useState<number | null>(null);
  const max = niceMax(Math.max(budget ?? 0, ...days.map((d) => d.total)) * 1.1);
  const n = days.length;
  const slot = n ? width / n : 0;
  const barW = Math.max(3, Math.min(28, slot * 0.62));
  const y = (v: number) => height - (v / max) * height;
  const many = n > 10;

  const sel = selected !== null ? days[selected] : null;
  const label = (iso: string) => {
    const d = new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8)));
    return many ? String(d.getDate()) : d.toLocaleDateString(undefined, { weekday: 'narrow' });
  };

  return (
    <View className="gap-2">
      {/* Readout: selected day, or the hint */}
      <Text className="h-5 text-sm text-muted">
        {sel ? (
          <>
            <Text className="font-semibold text-ink dark:text-neutral-100">
              {new Date(Number(sel.date.slice(0, 4)), Number(sel.date.slice(5, 7)) - 1, Number(sel.date.slice(8))).toLocaleDateString(
                undefined,
                { weekday: 'short', day: 'numeric', month: 'short' }
              )}
            </Text>
            {' · '}
            {format(sel.total)}
            {budget !== null && sel.total > budget ? ` · ${format(sel.total - budget)} over` : ''}
          </>
        ) : (
          days.every((d) => d.total === 0) ? 'No spending logged in these days yet' : 'Tap a bar to see the day'
        )}
      </Text>

      <View onLayout={onLayout} style={{ height }}>
        {width > 0 && (
          <Svg width={width} height={height}>
            <Line x1={0} x2={width} y1={height - 0.5} y2={height - 0.5} stroke={colors.grid} strokeWidth={1} />
            {days.map((d, i) => {
              if (d.total <= 0) return null;
              const h = Math.max(4, height - y(d.total));
              const x = i * slot + (slot - barW) / 2;
              const top = height - h;
              const rad = Math.min(4, barW / 2, h);
              const over = budget !== null && d.total > budget;
              const dim = selected !== null && selected !== i;
              return (
                <Path
                  key={d.date}
                  d={`M ${x} ${height} V ${top + rad} Q ${x} ${top} ${x + rad} ${top} H ${x + barW - rad} Q ${x + barW} ${top} ${x + barW} ${top + rad} V ${height} Z`}
                  fill={over ? OVER : colors.brand}
                  opacity={dim ? 0.35 : 1}
                />
              );
            })}
            {budget !== null && budget > 0 && (
              <Line
                x1={0}
                x2={width}
                y1={y(budget)}
                y2={y(budget)}
                stroke={colors.text}
                strokeOpacity={0.55}
                strokeWidth={1.5}
                strokeDasharray="5 4"
              />
            )}
          </Svg>
        )}
        {/* Hit targets: one full-height column per day */}
        <View className="absolute inset-0 flex-row">
          {days.map((d, i) => (
            <Pressable
              key={d.date}
              className="flex-1"
              onPress={() => setSelected(selected === i ? null : i)}
              accessibilityLabel={`${d.date}: ${format(d.total)}`}
            />
          ))}
        </View>
      </View>

      <View className="flex-row">
        {days.map((d, i) => (
          <Text
            key={d.date}
            className={`flex-1 text-center text-[10px] ${selected === i ? 'font-bold text-ink dark:text-neutral-100' : 'text-muted'}`}>
            {!many || i % 5 === 0 || i === n - 1 ? label(d.date) : ''}
          </Text>
        ))}
      </View>
    </View>
  );
}

// ── Savings growth line ───────────────────────────────────────────────

export function GrowthLine({
  points,
  format,
  height = 150,
}: {
  points: { label: string; value: number }[];
  format: (minor: number) => string;
  height?: number;
}) {
  const colors = usePalette();
  const { width, onLayout } = useWidth();
  const [selected, setSelected] = useState<number | null>(null);
  const n = points.length;
  const max = niceMax(Math.max(...points.map((p) => p.value), 1));
  const padTop = 10;
  const padX = 6;
  const innerW = Math.max(0, width - padX * 2);
  const x = (i: number) => padX + (n > 1 ? (i / (n - 1)) * innerW : innerW / 2);
  const y = (v: number) => padTop + (1 - v / max) * (height - padTop - 2);
  const line = points.map((p, i) => `${i ? 'L' : 'M'} ${x(i)} ${y(p.value)}`).join(' ');
  const area = `${line} L ${x(n - 1)} ${height} L ${x(0)} ${height} Z`;
  const active = selected ?? n - 1;
  const p = points[active];

  return (
    <View className="gap-2">
      <Text className="h-5 text-sm text-muted">
        <Text className="font-semibold text-ink dark:text-neutral-100">{p?.label}</Text>
        {p ? ` · ${format(p.value)}` : ''}
      </Text>
      <View
        onLayout={onLayout}
        style={{ height }}
        onStartShouldSetResponder={() => true}
        onResponderGrant={(e) => setSelected(nearestIndex(e.nativeEvent.locationX - padX, innerW, n))}
        onResponderMove={(e) => setSelected(nearestIndex(e.nativeEvent.locationX - padX, innerW, n))}
        accessibilityLabel={`Savings over time, now ${p ? format(points[n - 1].value) : ''}`}>
        {width > 0 && n > 0 && (
          <Svg width={width} height={height}>
            <Defs>
              <LinearGradient id="fill" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={colors.brand} stopOpacity={0.18} />
                <Stop offset="1" stopColor={colors.brand} stopOpacity={0} />
              </LinearGradient>
            </Defs>
            <Line x1={0} x2={width} y1={height - 0.5} y2={height - 0.5} stroke={colors.grid} strokeWidth={1} />
            <Line x1={0} x2={width} y1={y(max / 2)} y2={y(max / 2)} stroke={colors.grid} strokeWidth={1} strokeDasharray="3 4" />
            <Path d={area} fill="url(#fill)" />
            <Path d={line} stroke={colors.brand} strokeWidth={2} fill="none" strokeLinejoin="round" strokeLinecap="round" />
            {/* Crosshair + marker on the active point */}
            <Line x1={x(active)} x2={x(active)} y1={padTop} y2={height} stroke={colors.textMuted} strokeOpacity={0.4} strokeWidth={1} />
            <Circle cx={x(active)} cy={y(p.value)} r={5} fill={colors.brand} stroke={colors.surface} strokeWidth={2} />
          </Svg>
        )}
      </View>
      <View className="flex-row justify-between px-1">
        <Text className="text-[10px] text-muted">{points[0]?.label}</Text>
        <Text className="text-[10px] text-muted">{points[n - 1]?.label}</Text>
      </View>
    </View>
  );
}

// ── Small two/three-way toggle used in chart headers ──

export function SegmentToggle<T extends string | number>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <View className="flex-row rounded-xl bg-canvas p-0.5 dark:bg-neutral-800">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={String(o.value)}
            onPress={() => onChange(o.value)}
            className={`rounded-lg px-3 py-1 ${on ? 'bg-white dark:bg-neutral-700' : ''}`}
            style={on ? { boxShadow: '0px 1px 3px rgba(24,24,27,0.1)' } : undefined}>
            <Text className={`text-xs font-semibold ${on ? 'text-ink dark:text-neutral-50' : 'text-muted'}`}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
