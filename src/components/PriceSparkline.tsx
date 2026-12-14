import { formatCurrencyValue } from '../lib/diffEngine';
import type { SkuPricePoint } from '../lib/vendorHistory';

interface PriceSparklineProps {
  points: SkuPricePoint[];
  currency: string;
  variant?: 'inline' | 'detailed';
  ariaLabel?: string;
}

export function PriceSparkline({
  points,
  currency,
  variant = 'inline',
  ariaLabel,
}: PriceSparklineProps) {
  if (points.length === 0) return null;

  const first = points[0].unitCost;
  const last = points[points.length - 1].unitCost;
  const deltaPct = first > 0 ? ((last - first) / first) * 100 : 0;

  const strokeColor =
    deltaPct > 0.5 ? '#BE123C' : deltaPct < -0.5 ? '#15803D' : '#475569';
  const fillColor =
    deltaPct > 0.5
      ? 'rgba(190, 18, 60, 0.08)'
      : deltaPct < -0.5
        ? 'rgba(21, 128, 61, 0.08)'
        : 'rgba(82, 82, 91, 0.08)';

  const width = variant === 'inline' ? 96 : 360;
  const height = variant === 'inline' ? 28 : 112;
  const padX = variant === 'inline' ? 6 : 18;
  const padY = variant === 'inline' ? 5 : 16;

  const values = points.map((p) => p.unitCost);
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const span = maxVal - minVal || Math.max(maxVal * 0.1, 0.01);

  const coords = points.map((pt, idx) => {
    const x =
      points.length === 1
        ? width / 2
        : padX + (idx / (points.length - 1)) * (width - padX * 2);
    const y =
      points.length === 1
        ? height / 2
        : height - padY - ((pt.unitCost - minVal) / span) * (height - padY * 2);
    return { x, y, pt };
  });

  const polylinePoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const areaPath =
    coords.length > 1
      ? `M ${coords[0].x.toFixed(1)},${(height - padY).toFixed(1)} ` +
        coords.map((c) => `L ${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ') +
        ` L ${coords[coords.length - 1].x.toFixed(1)},${(height - padY).toFixed(1)} Z`
      : '';

  if (variant === 'inline') {
    return (
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={ariaLabel || `Unit cost trajectory across ${points.length} snapshots`}
        className="inline-block overflow-visible"
      >
        {areaPath && <path d={areaPath} fill={fillColor} />}
        {coords.length > 1 && (
          <polyline
            fill="none"
            stroke={strokeColor}
            strokeWidth={1.75}
            strokeLinecap="round"
            strokeLinejoin="round"
            points={polylinePoints}
          />
        )}
        {coords.map((c, idx) => (
          <circle
            key={`${c.pt.snapshotId}-${idx}`}
            cx={c.x}
            cy={c.y}
            r={idx === coords.length - 1 ? 2.8 : 1.8}
            fill={idx === coords.length - 1 ? strokeColor : '#FFFFFF'}
            stroke={strokeColor}
            strokeWidth={1.25}
          />
        ))}
      </svg>
    );
  }

  return (
    <div className="bg-white border border-[#E2E6EE] rounded-lg p-4">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={ariaLabel || `12-month unit cost chart across ${points.length} snapshots`}
        className="w-full h-28 overflow-visible"
      >
        {/* Subtle horizontal baseline gridlines */}
        <line
          x1={padX}
          y1={padY}
          x2={width - padX}
          y2={padY}
          stroke="#F1F4F8"
          strokeDasharray="3 3"
        />
        <line
          x1={padX}
          y1={height / 2}
          x2={width - padX}
          y2={height / 2}
          stroke="#F1F4F8"
          strokeDasharray="3 3"
        />
        <line
          x1={padX}
          y1={height - padY}
          x2={width - padX}
          y2={height - padY}
          stroke="#E2E6EE"
        />

        {areaPath && <path d={areaPath} fill={fillColor} />}
        {coords.length > 1 && (
          <polyline
            fill="none"
            stroke={strokeColor}
            strokeWidth={2.25}
            strokeLinecap="round"
            strokeLinejoin="round"
            points={polylinePoints}
          />
        )}
        {coords.map((c, idx) => (
          <g key={`${c.pt.snapshotId}-${idx}`}>
            <circle
              cx={c.x}
              cy={c.y}
              r={idx === coords.length - 1 ? 4 : 3}
              fill={idx === coords.length - 1 ? strokeColor : '#FFFFFF'}
              stroke={strokeColor}
              strokeWidth={1.75}
            />
          </g>
        ))}
      </svg>

      {/* Point-by-point ledger below chart */}
      <div className="mt-3 divide-y divide-[#F1F4F8] border-t border-[#E2E6EE] text-xs">
        {points.map((pt, idx) => {
          const prev = idx > 0 ? points[idx - 1] : null;
          const packShrank = prev ? pt.packQty < prev.packQty : false;
          const stepPct =
            prev && prev.unitCost > 0
              ? ((pt.unitCost - prev.unitCost) / prev.unitCost) * 100
              : null;

          return (
            <div key={pt.snapshotId} className="py-2 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="font-mono tabular-nums text-[11px] text-[#475569]">
                  {pt.effectiveDate}
                </div>
                <div className="text-[#111318] font-medium truncate">{pt.label}</div>
              </div>
              <div className="text-right font-mono tabular-nums shrink-0">
                <div className="font-semibold text-[#111318]">
                  {formatCurrencyValue(pt.unitCost, currency)}/{pt.packUnit}
                </div>
                <div className="text-[11px] text-[#475569]">
                  {formatCurrencyValue(pt.price, currency)} ÷ {pt.packQty}
                  {packShrank && (
                    <span className="ml-1.5 text-[#BE123C] font-semibold">Shrink</span>
                  )}
                  {stepPct !== null && Math.abs(stepPct) >= 0.1 && (
                    <span
                      className={`ml-1.5 font-semibold ${
                        stepPct > 0 ? 'text-[#BE123C]' : 'text-[#15803D]'
                      }`}
                    >
                      ({stepPct > 0 ? '+' : ''}
                      {stepPct.toFixed(1)}%)
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
