import React from 'react';
import { TouchableOpacity, Text, StyleSheet, ViewStyle, TextStyle, ActivityIndicator, View } from 'react-native';
import { COLORS } from '@utils/colors';
import { LinearGradient } from 'expo-linear-gradient';

interface ButtonProps {
  onPress: () => void;
  title: string;
  variant?: 'primary' | 'secondary' | 'destructive' | 'outline' | 'ghost';
  size?: 'small' | 'medium' | 'large';
  disabled?: boolean;
  loading?: boolean;
  style?: ViewStyle;
  textStyle?: TextStyle;
  isDark?: boolean;
  icon?: React.ReactNode;
}

const Button: React.FC<ButtonProps> = ({
  onPress,
  title,
  variant = 'primary',
  size = 'medium',
  disabled = false,
  loading = false,
  style,
  textStyle,
  isDark = false,
  icon,
}) => {
  const colors = isDark ? COLORS.dark : COLORS.light;

  const isDisabled = disabled || loading;

  const sizes: Record<string, { py: number; px: number; minH: number; font: number }> = {
    small: { py: 8, px: 16, minH: 36, font: 13 },
    medium: { py: 12, px: 20, minH: 44, font: 14 },
    large: { py: 16, px: 24, minH: 52, font: 15 },
  };
  const s = sizes[size];

  const disabledBg = (colors as any).disabledButtonBg ?? '#2A211B';
  const disabledText = (colors as any).disabledButtonText ?? '#776B61';

  const content = (
    <>
      {loading ? (
        <ActivityIndicator color={variant === 'primary' ? '#190E02' : colors.foreground} size="small" />
      ) : (
        <>
          {icon}
          <Text
            style={[
              styles.text,
              { fontSize: s.font, fontWeight: '600' },
              textStyle,
              isDisabled && variant !== 'primary' ? { color: disabledText } : null,
            ]}
          >
            {title}
          </Text>
        </>
      )}
    </>
  );

  if (variant === 'primary') {
    return (
      <TouchableOpacity
        onPress={onPress}
        disabled={isDisabled}
        activeOpacity={0.85}
        style={[{ minHeight: s.minH, borderRadius: 14, overflow: 'hidden' }, style]}
      >
        {isDisabled ? (
          <View style={[styles.button, { backgroundColor: disabledBg, paddingVertical: s.py, paddingHorizontal: s.px, minHeight: s.minH, justifyContent: 'center', alignItems: 'center', flexDirection: 'row', gap: 8 }]}>
            {content}
          </View>
        ) : (
          <LinearGradient
            colors={[(colors as any).orangeGradientStart ?? '#FFA126', (colors as any).orangeGradientEnd ?? '#D67600']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[styles.button, { paddingVertical: s.py, paddingHorizontal: s.px, minHeight: s.minH, justifyContent: 'center', alignItems: 'center', flexDirection: 'row', gap: 8 }]}
          >
            {content}
          </LinearGradient>
        )}
      </TouchableOpacity>
    );
  }

  const variantStyle: ViewStyle =
    variant === 'destructive'
      ? { backgroundColor: '#FF5C58', borderColor: '#FF5C58' }
      : variant === 'outline'
      ? { backgroundColor: 'transparent', borderColor: colors.primary, borderWidth: 1.5 }
      : variant === 'ghost'
      ? { backgroundColor: 'transparent', borderColor: 'transparent' }
      : { backgroundColor: colors.secondary, borderColor: colors.border };

  const textColor =
    variant === 'destructive'
      ? '#FFFFFF'
      : variant === 'outline' || variant === 'ghost'
      ? colors.primary
      : colors.secondaryForeground;

  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={isDisabled}
      activeOpacity={0.85}
      style={[
        styles.button,
        variantStyle,
        { paddingVertical: s.py, paddingHorizontal: s.px, minHeight: s.minH, borderRadius: 14, justifyContent: 'center', alignItems: 'center', flexDirection: 'row', gap: 8 },
        isDisabled && { backgroundColor: disabledBg, borderColor: disabledBg },
        style,
      ]}
    >
      <Text style={[styles.text, { fontSize: s.font, fontWeight: '600', color: isDisabled ? disabledText : textColor }, textStyle]}>
        {loading ? '...' : title}
      </Text>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  text: {
    textAlign: 'center',
  },
});

export default Button;