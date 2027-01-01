import { useColorScheme } from 'react-native';
import { dark, light } from './palette';

export type { Palette } from './palette';

/** Light or dark colours, following the phone's appearance setting. */
export const useTheme = () => (useColorScheme() === 'dark' ? dark : light);

export const categoryLook: Record<string, { icon: string; color: string }> = {
  'Rent & fees': { icon: 'home', color: '#5856D6' },
  'Credit card': { icon: 'card', color: '#8E8E93' },
  Food: { icon: 'restaurant', color: '#FF9500' },
  Entertainment: { icon: 'film', color: '#FF2D55' },
  Transport: { icon: 'bus', color: '#007AFF' },
  Subscriptions: { icon: 'repeat', color: '#AF52DE' },
  Utilities: { icon: 'flash', color: '#FFCC00' },
  Health: { icon: 'medkit', color: '#34C759' },
  Income: { icon: 'cash', color: '#248A3D' },
  Other: { icon: 'ellipsis-horizontal', color: '#8E8E93' },
};
