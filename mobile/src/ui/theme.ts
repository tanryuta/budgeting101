import { useColorScheme } from 'react-native';

// iOS system colours, light and dark.
const light = {
  bg: '#F2F2F7', card: '#FFFFFF', text: '#000000', sub: '#6C6C70', line: '#C6C6C8', fill: '#E5E5EA',
  segment: '#FFFFFF', blue: '#007AFF', green: '#248A3D', red: '#D70015', orange: '#C93400',
};
const dark: typeof light = {
  bg: '#000000', card: '#1C1C1E', text: '#FFFFFF', sub: '#98989F', line: '#38383A', fill: '#2C2C2E',
  segment: '#636366', blue: '#0A84FF', green: '#30D158', red: '#FF453A', orange: '#FF9F0A',
};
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
