import React from 'react';
import { View, ViewStyle, StyleSheet, TouchableOpacity } from 'react-native';
import { COLORS } from '@utils/colors';

interface CardProps {
  children: React.ReactNode;
  style?: ViewStyle;
  isDark?: boolean;
  pressable?: boolean;
  onPress?: () => void;
}

const Card: React.FC<CardProps> = ({ children, style, isDark = false, pressable, onPress }) => {
  const colors = isDark ? COLORS.dark : COLORS.light;

  const Wrapper = pressable ? TouchableOpacity : View;

  return (
    <Wrapper
      onPress={onPress}
      activeOpacity={pressable ? 0.85 : 1}
      style={[
        styles.card,
        {
          backgroundColor: colors.card,
          borderColor: (colors as any).cardBorder ?? colors.border,
          borderWidth: 1,
        },
        style,
      ]}
    >
      {children}
    </Wrapper>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: 20,
    overflow: 'hidden',
    padding: 13,
  },
});

export default Card;
