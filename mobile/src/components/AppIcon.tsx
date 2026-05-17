import React from 'react';
import { StyleProp, TextStyle } from 'react-native';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import { Colors } from '../theme/colors';

export type IconName = React.ComponentProps<typeof MaterialIcons>['name'];

interface Props {
  name: IconName;
  size?: number;
  color?: string;
  style?: StyleProp<TextStyle>;
}

export const AppIcon: React.FC<Props> = ({
  name,
  size = 22,
  color = Colors.textPrimary,
  style,
}) => <MaterialIcons name={name} size={size} color={color} style={style} />;
