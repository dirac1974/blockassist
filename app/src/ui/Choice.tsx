import { useRef, useState } from 'react';
import { Pressable, View, type HostInstance, type KeyDownEvent } from 'react-native';
import { onSpace } from './a11y';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';
import { isWeb, useTheme } from './theme';
import { radius, space } from './tokens';

export interface ChoiceOption<V extends string | number> {
  value: V;
  label: string;
  detail?: string;
  icon?: IconName;
  amount?: string; // set in sign type at the end: "$7.10"
  lang?: string; // when the label is in another language than the page
}

export interface ChoiceGroupProps<V extends string | number> {
  label: string; // the question, read before the choices
  showLabel?: boolean; // false when the page title already asks it
  options: readonly ChoiceOption<V>[];
  value: V | null;
  onChange: (value: V) => void;
}

/** Pick one. Arrow keys move and choose, as in any radio group. */
export function ChoiceGroup<V extends string | number>({ label, showLabel = true, options, value, onChange }: ChoiceGroupProps<V>) {
  const refs = useRef<(HostInstance | null)[]>([]);
  const move = (from: number, e: KeyDownEvent) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.nativeEvent.key];
    if (!isWeb || !step) return;
    e.preventDefault();
    const to = (from + step + options.length) % options.length;
    onChange(options[to]!.value);
    refs.current[to]?.focus();
  };
  const active = options.findIndex((o) => o.value === value);
  return (
    <View role="radiogroup" aria-label={label} style={{ gap: space.md }}>
      {showLabel ? <Text variant="heading" aria-hidden>{label}</Text> : null}
      {options.map((option, i) => (
        <ChoiceRow
          key={option.value}
          option={option}
          selected={i === active}
          tabIndex={i === Math.max(0, active) ? 0 : -1}
          setRef={(node) => { refs.current[i] = node; }}
          onPress={() => onChange(option.value)}
          onArrow={(e) => move(i, e)}
        />
      ))}
    </View>
  );
}

interface RowProps<V extends string | number> {
  option: ChoiceOption<V>; selected: boolean; tabIndex: 0 | -1;
  setRef: (node: HostInstance | null) => void; onPress: () => void; onArrow: (e: KeyDownEvent) => void;
}

function ChoiceRow<V extends string | number>({ option, selected, tabIndex, setRef, onPress, onArrow }: RowProps<V>) {
  const { c, textScale } = useTheme();
  const [hover, setHover] = useState(false);
  const stacked = textScale >= 1.5;
  const ring = 32 * Math.min(1.5, textScale);
  const pressOnSpace = onSpace(onPress);
  return (
    <Pressable
      ref={setRef}
      role="radio"
      aria-checked={selected}
      aria-label={isWeb ? undefined : [option.label, option.amount, option.detail].filter(Boolean).join(', ')}
      tabIndex={tabIndex}
      onPress={onPress}
      onKeyDown={(e) => { pressOnSpace(e); onArrow(e); }}
      onHoverIn={() => setHover(true)}
      onHoverOut={() => setHover(false)}
      style={({ pressed }) => ({
        minHeight: 72,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.lg,
        borderRadius: radius.control,
        borderWidth: selected ? 4 : 2,
        borderColor: selected ? c.goEdge : c.line,
        paddingVertical: selected ? space.md : space.md + 2,
        paddingHorizontal: selected ? space.lg : space.lg + 2,
        backgroundColor: selected || pressed || hover ? c.tint : c.panel,
      })}
    >
      <View
        aria-hidden
        {...{ dataSet: { mark: selected ? 'on' : 'off' } }}
        style={{
          width: ring, height: ring, borderRadius: ring / 2, flexShrink: 0, borderWidth: selected ? 0 : 2.5, borderColor: c.line,
          backgroundColor: selected ? c.goText : c.panel, alignItems: 'center', justifyContent: 'center',
        }}
      >
        {selected ? <Icon name="check" color="panel" size={22} stroke={3.4} /> : null}
      </View>
      {option.icon && !stacked ? <Icon name={option.icon} color="ink" /> : null}
      {/* In the order it should be heard: the answer, its amount, the explanation. */}
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: stacked ? 'column' : 'row', alignItems: stacked ? 'flex-start' : 'center', columnGap: space.md }}>
          <Text variant="button" style={stacked ? undefined : { flex: 1 }} {...{ lang: option.lang }}>{option.label}</Text>
          {option.amount ? <Text variant="amount">{option.amount}</Text> : null}
        </View>
        {option.detail ? <Text variant="small" tone="soft">{option.detail}</Text> : null}
      </View>
    </Pressable>
  );
}

