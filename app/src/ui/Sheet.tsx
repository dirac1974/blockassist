import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Animated, Easing, Modal, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useT } from '@/i18n';
import { useBackCloses } from './backCloses';
import { Button } from './Button';
import { Text } from './Text';
import { isWeb, useTheme } from './theme';
import { motion, radius, size, space } from './tokens';

export interface SheetProps { open: boolean; onClose: () => void; title: string; children?: ReactNode; footer?: ReactNode; closeLabel?: string | null }

/** A panel over the page. Keyboard focus stays inside, Escape and the phone's back button close it, focus returns where it was. */
export function Sheet({ open, onClose, title, children, footer, closeLabel }: SheetProps) {
  const { c, wide, height, reducedMotion } = useTheme();
  const t = useT('common');
  const insets = useSafeAreaInsets();
  const titleId = useId();
  useBackCloses(open && isWeb, onClose); // on phones the Modal hears Back itself
  const slide = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!open) return;
    if (reducedMotion) { slide.setValue(1); return; }
    slide.setValue(0);
    const animation = Animated.timing(slide, { toValue: 1, duration: motion.slide, easing: Easing.out(Easing.cubic), useNativeDriver: !isWeb });
    animation.start();
    return () => animation.stop();
  }, [open, reducedMotion, slide]);

  return (
    <Modal visible={open} transparent animationType="none" onRequestClose={onClose} {...(isWeb ? { 'aria-labelledby': titleId } : null)}>
      <View style={{ flex: 1, justifyContent: wide ? 'center' : 'flex-end', alignItems: wide ? 'center' : 'stretch' }}>
        {/* Not a control: Close and Escape do the same, so screen readers skip it. */}
        <View aria-hidden onStartShouldSetResponder={() => true} onResponderRelease={onClose} style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: c.veil }} />
        <Animated.View
          accessibilityViewIsModal
          style={{
            width: wide ? size.dock + 40 : undefined,
            maxHeight: height * 0.92,
            backgroundColor: c.panel,
            borderRadius: wide ? radius.panel : undefined,
            borderTopLeftRadius: radius.panel,
            borderTopRightRadius: radius.panel,
            borderWidth: 1,
            borderBottomWidth: wide ? 1 : 0,
            borderColor: c.line,
            opacity: wide ? slide : 1,
            transform: [{ translateY: slide.interpolate({ inputRange: [0, 1], outputRange: [wide ? 24 : height * 0.5, 0] }) }],
          }}
        >
          <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ padding: space.xl, paddingTop: space.xl + 4, gap: space.lg }}>
            <Text id={titleId} variant="title" heading={2} tabIndex={isWeb ? -1 : undefined}>{title}</Text>
            {children}
          </ScrollView>
          <View style={{ gap: space.md, paddingHorizontal: space.xl, paddingBottom: space.xl + (wide ? 0 : insets.bottom) }}>
            {footer}
            {closeLabel === null ? null : <Button kind={footer ? 'secondary' : 'primary'} label={closeLabel ?? t('nav.close')} onPress={onClose} />}
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

export interface ConfirmDialogProps {
  open: boolean;
  title: string; // the question: "Cancel this ride?"
  body?: string; // what happens if they do
  confirmLabel: string; // what the button does: "Yes, cancel the ride"
  cancelLabel: string; // "Keep my ride"
  danger?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export function ConfirmDialog({ open, title, body, confirmLabel, cancelLabel, danger = false, loading, onConfirm, onClose }: ConfirmDialogProps) {
  return (
    <Sheet open={open} onClose={onClose} title={title} closeLabel={cancelLabel} footer={<Button kind={danger ? 'danger' : 'primary'} label={confirmLabel} loading={loading} onPress={onConfirm} />}>
      {body ? <Text>{body}</Text> : null}
    </Sheet>
  );
}
