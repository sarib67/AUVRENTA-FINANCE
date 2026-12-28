import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { AnimatedNumber } from './AnimatedNumber';

interface PerformanceGaugeProps {
  score: number;
  trendPoints: number;
  tierLabel: string;
  targetAchievementPct: number;
  monthlyPerformancePct: number;
}

export function PerformanceGauge({
  score,
  trendPoints,
  tierLabel,
  targetAchievementPct,
  monthlyPerformancePct,
}: PerformanceGaugeProps) {
  const [inView, setInView] = useState(false);
  const clampedScore = Math.max(0, Math.min(100, score));
  const totalTicks = 28;
  const activeTicks = Math.round((clampedScore / 100) * totalTicks);

  useEffect(() => {
    const t = setTimeout(() => setInView(true), 80);
    return () => clearTimeout(t);
  }, []);

  // Needle angle from -90 deg (left) to +90 deg (right)
  const angleDeg = -90 + (clampedScore / 100) * 180;

  const trendBadgeColor =
    trendPoints > 0
      ? 'text-[#54C99A]'
      : trendPoints < 0
        ? 'text-[#F07878]'
        : 'text-[#A3A3A3]';

  const monthlyColor =
    monthlyPerformancePct > 0
      ? 'text-[#54C99A]'
      : monthlyPerformancePct < 0
        ? 'text-[#F07878]'
        : 'text-[#A3A3A3]';

  const tierDescription =
    tierLabel === 'No activity yet'
      ? 'Add accounts and record transactions to calculate your score.'
      : tierLabel === 'Ahead of plan'
        ? 'Liquidity, operating margin and revenue pace are ahead of plan.'
        : tierLabel === 'On Track'
          ? 'Operating liquidity and revenue velocity are aligned with targets.'
          : tierLabel === 'Steady'
            ? 'Core liquidity is stable; growing revenue or trimming costs will raise your score.'
            : 'Focus on positive net cash flow and maintaining reserve coverage.';

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.25 }}
      onViewportEnter={() => setInView(true)}
      transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
      className="relative overflow-hidden h-full rounded-[18px] bg-[#171717] dark:bg-[#191919] text-[#F5F5F5] border border-[#262626] dark:border-[#303030] shadow-[0_12px_32px_-18px_rgba(0,0,0,0.45)] p-6 flex flex-col justify-between min-h-[340px]"
    >
      <div className="aurelis-accent-hairline" aria-hidden="true" />
      <div className="flex items-start justify-between gap-4">
        <div>
          <span className="block text-xs font-medium text-[#B69B70] mb-1">
            Treasury Index
          </span>
          <h2 className="text-base font-semibold tracking-[-0.015em] text-white">Financial performance</h2>
          <p className="text-xs text-[#A3A3A3] mt-1">
            Composite score · {targetAchievementPct}% target achieved
          </p>
        </div>
        <span className={`text-xs font-medium font-mono-num whitespace-nowrap ${trendBadgeColor}`}>
          {trendPoints > 0 ? '+' : ''}
          {trendPoints} pts
        </span>
      </div>

      <div className="relative flex flex-col items-center justify-center my-4">
        <svg viewBox="0 0 260 145" className="w-full max-w-[280px] overflow-visible" aria-hidden="true">
          {/* Segmented semicircular arc ticks */}
          {Array.from({ length: totalTicks }).map((_, idx) => {
            const frac = idx / (totalTicks - 1);
            const theta = Math.PI + frac * Math.PI; // 180° to 360°
            const rInner = 84;
            const rOuter = 104;
            const cx = 130;
            const cy = 128;
            const x1 = cx + rInner * Math.cos(theta);
            const y1 = cy + rInner * Math.sin(theta);
            const x2 = cx + rOuter * Math.cos(theta);
            const y2 = cy + rOuter * Math.sin(theta);
            const isActive = inView && idx < activeTicks;

            return (
              <line
                key={idx}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={isActive ? '#FFFFFF' : '#383838'}
                strokeWidth="3.2"
                strokeLinecap="round"
                style={{
                  transition: `stroke 240ms ease ${idx * 18}ms`,
                }}
              />
            );
          })}

          {/* Animated indicator needle */}
          <g
            transform={`translate(130, 128) rotate(${inView ? angleDeg : -90})`}
            style={{
              transition: 'transform 900ms cubic-bezier(0.16, 1, 0.3, 1)',
            }}
          >
            <line x1="0" y1="-58" x2="0" y2="-76" stroke="#54C99A" strokeWidth="2.5" strokeLinecap="round" />
            <circle cx="0" cy="-76" r="3.5" fill="#54C99A" />
          </g>
        </svg>

        <div className="absolute bottom-2 flex flex-col items-center text-center">
          <div className="text-[44px] leading-none font-semibold tracking-tight text-white font-mono-num">
            <AnimatedNumber value={inView ? clampedScore : 0} />
          </div>
          <p className="text-xs text-[#A3A3A3] mt-1.5">of 100 points</p>
        </div>
      </div>

      <div className="pt-4 border-t border-[#282828] flex items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-white">{tierLabel}</p>
          <p className="text-xs text-[#A3A3A3] mt-0.5">{tierDescription}</p>
        </div>
        <div className="text-right shrink-0">
          <span className={`text-xs font-mono-num ${monthlyColor}`}>
            {monthlyPerformancePct > 0 ? '+' : ''}
            {monthlyPerformancePct}%
          </span>
          <p className="text-[11px] text-[#A3A3A3]">vs prior period</p>
        </div>
      </div>
    </motion.div>
  );
}
