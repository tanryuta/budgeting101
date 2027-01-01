import { useState } from 'react';
import { View } from 'react-native';
import { Segmented } from '../ui/kit';
import CashFlowScreen from './CashFlowScreen';
import ForecastScreen from './ForecastScreen';

export default function PlanScreen() {
  const [part, setPart] = useState<'flow' | 'forecast'>('flow');
  const above = (
    <View style={{ paddingHorizontal: 16, paddingTop: 8 }}>
      <Segmented value={part} onChange={setPart} options={[{ id: 'flow', label: 'Cash flow' }, { id: 'forecast', label: 'Forecast' }]} />
    </View>
  );
  return part === 'flow' ? <CashFlowScreen above={above} /> : <ForecastScreen above={above} />;
}
