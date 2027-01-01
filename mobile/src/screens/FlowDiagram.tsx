import { Platform } from 'react-native';
import Svg, { Path, Rect, Text as SvgText } from 'react-native-svg';
import type { FlowNode } from '../logic/finance';
import { money } from '../logic/format';
import { categoryLook, useTheme } from '../ui/theme';

/** Money in on the left, where it went on the right. Each row is tall enough for a two-line label. */
export default function FlowDiagram({ left, right, total, width }: { left: FlowNode[]; right: FlowNode[]; total: number; width: number }) {
  const c = useTheme();
  const font = Platform.OS === 'web' ? 'system-ui, sans-serif' : undefined; // iOS uses its own
  const LABEL = 100, BAR = 8, GAP = 8, MIN = 28;
  const rows = Math.max(left.length, right.length, 1);
  const H = Math.max(220, rows * (MIN + GAP));
  const scale = (H * 0.7) / (total || 1);
  const xl = LABEL, xm = (width - BAR) / 2, xr = width - LABEL - BAR;
  const midTop = (H - total * scale) / 2;

  // A node's slot is at least MIN tall so labels never overlap; its bar keeps the true proportion.
  const place = (nodes: FlowNode[]) => {
    const slots = nodes.map((n) => Math.max(MIN, n.v * scale));
    let y = (H - slots.reduce((a, b) => a + b, 0) - GAP * (nodes.length - 1)) / 2;
    let mid = midTop;
    return nodes.map((n, i) => {
      const h = Math.max(1, n.v * scale);
      const out = { ...n, h, y: y + (slots[i] - h) / 2, mid, centre: y + slots[i] / 2 };
      y += slots[i] + GAP;
      mid += h;
      return out;
    });
  };
  const ribbon = (x0: number, y0: number, x1: number, y1: number, h: number) => {
    const half = (x0 + x1) / 2;
    return `M${x0} ${y0}C${half} ${y0} ${half} ${y1} ${x1} ${y1}L${x1} ${y1 + h}C${half} ${y1 + h} ${half} ${y0 + h} ${x0} ${y0 + h}Z`;
  };
  const colour = (n: FlowNode, side: 'in' | 'out') =>
    n.bal ? (side === 'in' ? c.orange : c.green) : side === 'in' ? c.green : (categoryLook[n.name]?.color ?? '#30B0C7');
  const short = (name: string) => (name.length > 12 ? `${name.slice(0, 11)}…` : name);
  const label = (x: number, y: number, n: FlowNode, anchor: 'start' | 'end') => [
    <SvgText key="n" x={x} y={y - 2} fontSize={11} fontFamily={font} fill={c.text} textAnchor={anchor}>{short(n.name)}</SvgText>,
    <SvgText key="v" x={x} y={y + 11} fontSize={11} fontFamily={font} fill={c.sub} textAnchor={anchor}>{money(Math.round(n.v * 100), false)}</SvgText>,
  ];

  return (
    <Svg width={width} height={H} accessibilityLabel={`Money in: ${left.map((n) => `${n.name} ${n.v}`).join(', ')}. Out: ${right.map((n) => `${n.name} ${n.v}`).join(', ')}`}>
      {place(left).map((n, i) => [
        <Path key={`p${i}`} d={ribbon(xl, n.y, xm, n.mid, n.h)} fill={colour(n, 'in')} opacity={0.3} />,
        <Rect key={`r${i}`} x={xl - BAR} y={n.y} width={BAR} height={n.h} rx={2} fill={colour(n, 'in')} />,
        ...label(xl - BAR - 6, n.centre, n, 'end'),
      ])}
      <Rect x={xm} y={midTop} width={BAR} height={Math.max(1, total * scale)} rx={2} fill={c.sub} />
      {place(right).map((n, i) => [
        <Path key={`p${i}`} d={ribbon(xm + BAR, n.mid, xr, n.y, n.h)} fill={colour(n, 'out')} opacity={0.3} />,
        <Rect key={`r${i}`} x={xr} y={n.y} width={BAR} height={n.h} rx={2} fill={colour(n, 'out')} />,
        ...label(xr + BAR + 6, n.centre, n, 'start'),
      ])}
    </Svg>
  );
}
