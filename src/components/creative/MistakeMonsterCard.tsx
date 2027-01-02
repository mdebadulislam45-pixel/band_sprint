import React from 'react';
import { Swords } from 'lucide-react';
import { REWARD_AMBER, type MistakeMonster } from '../../utils/creativeBundle';
import { BarnabyReaction } from './BarnabyReaction';
import { CARD_CLASS, PINE, PINE_BRIGHT } from './shared';

export interface MistakeMonsterCardProps {
  monster: MistakeMonster;
  onFight?: () => void;
  className?: string;
}

/**
 * Flat 2D SVG monster (no emoji, no glow). It weakens visually as
 * the HP ratio drops — cracks, worried brows, slump, bandage — and
 * rests grey with closed happy eyes when there is no monster.
 * Boss state renders larger with a crown spike row.
 */
function MonsterSvg({ monster }: { monster: MistakeMonster }) {
  const { state, hp, maxHp } = monster;
  const none = state === 'none';
  const hpRatio = maxHp > 0 ? Math.min(1, Math.max(0, hp / maxHp)) : 0;
  const weak = !none && hpRatio < 0.35;
  const body = none ? '#94A3B8' : weak ? '#5B7A72' : state === 'boss' ? '#24473F' : '#2F5D55';
  const belly = none ? '#E2E8F0' : '#DCE9E4';
  const slump = none ? 4 : weak ? 3 : 0;
  const sizeClass =
    state === 'boss' ? 'w-28 h-28 sm:w-32 sm:h-32' : state === 'weak' ? 'w-20 h-20 sm:w-24 sm:h-24' : 'w-24 h-24 sm:w-28 sm:h-28';

  return (
    <svg
      viewBox="0 0 120 110"
      className={`${sizeClass} shrink-0`}
      role="img"
      aria-label={none ? 'No mistake monster — all clear' : `${monster.label}, level ${monster.level}`}
    >
      <path d="M32 30 L24 10 L44 22 Z" fill={none ? '#CBD5E1' : '#E8D9B8'} />
      <path d="M88 30 L96 10 L76 22 Z" fill={none ? '#CBD5E1' : '#E8D9B8'} />
      {state === 'boss' && (
        <g fill={REWARD_AMBER} aria-hidden="true">
          <path d="M48 16 L54 4 L60 14 L66 4 L72 16 L68 22 L52 22 Z" />
        </g>
      )}
      <g transform={`translate(0 ${slump})`}>
        <ellipse cx="60" cy="66" rx="42" ry="38" fill={body} />
        <ellipse cx="60" cy="80" rx="24" ry="20" fill={belly} />
        <ellipse cx="16" cy="72" rx="9" ry="14" fill={body} transform="rotate(18 16 72)" />
        <ellipse cx="104" cy="72" rx="9" ry="14" fill={body} transform="rotate(-18 104 72)" />
        {none ? (
          <g stroke="#334155" strokeWidth="3.5" strokeLinecap="round" fill="none">
            <path d="M37 58 Q45 64 53 58" />
            <path d="M67 58 Q75 64 83 58" />
            <path d="M50 78 Q60 86 70 78" />
          </g>
        ) : (
          <g>
            <circle cx="45" cy="57" r="8" fill="#FFFFFF" />
            <circle cx="75" cy="57" r="8" fill="#FFFFFF" />
            <circle cx="45" cy={weak ? 60 : 58} r="3.6" fill="#1E293B" />
            <circle cx="75" cy={weak ? 60 : 58} r="3.6" fill="#1E293B" />
            {hpRatio < 0.6 && (
              <g stroke="#1E293B" strokeWidth="3" strokeLinecap="round">
                <path d="M37 45 L53 49" />
                <path d="M83 45 L67 49" />
              </g>
            )}
            {weak ? (
              <path
                d="M46 82 Q53 77 60 82 Q67 87 74 82"
                fill="none"
                stroke="#1E293B"
                strokeWidth="3.5"
                strokeLinecap="round"
              />
            ) : (
              <g>
                <path d="M44 78 Q60 90 76 78 L74 86 Q60 95 46 86 Z" fill="#1E293B" />
                <path d="M50 81 L53 81 L51.5 87 Z" fill="#FFFFFF" />
                <path d="M67 81 L70 81 L68.5 87 Z" fill="#FFFFFF" />
              </g>
            )}
            {hpRatio < 0.65 && (
              <path
                d="M88 44 L82 54 L89 58 L84 68"
                fill="none"
                stroke="#123B34"
                strokeWidth="2.5"
                strokeLinecap="round"
                opacity="0.7"
              />
            )}
            {weak && (
              <path
                d="M30 40 L36 50 L30 56 L37 64"
                fill="none"
                stroke="#123B34"
                strokeWidth="2.5"
                strokeLinecap="round"
                opacity="0.7"
              />
            )}
            {hpRatio > 0 && hpRatio < 0.2 && (
              <g transform="rotate(-18 60 34)">
                <rect x="46" y="29" width="28" height="10" rx="5" fill="#F3D9A4" />
                <rect x="55" y="29" width="10" height="10" fill="#E8C88A" />
              </g>
            )}
          </g>
        )}
      </g>
      <ellipse cx="42" cy="104" rx="12" ry="5" fill={body} />
      <ellipse cx="78" cy="104" rx="12" ry="5" fill={body} />
    </svg>
  );
}

/**
 * Mistake Monster — open mistakes as one flat 2D monster.
 * Honest states from core: state 'none' means no open mistakes
 * (no fake fight button); HP bar shows hp/maxHp where maxHp
 * includes mastered mistakes, so progress is real. Amber appears
 * only as the near-defeat reward cue (and the boss crown).
 */
export const MistakeMonsterCard: React.FC<MistakeMonsterCardProps> = ({ monster, onFight, className }) => {
  const { hp, maxHp, level, state, label, bangla, detail } = monster;
  const none = state === 'none';
  const hpRatio = maxHp > 0 ? Math.min(1, Math.max(0, hp / maxHp)) : 0;
  const nearDefeat = !none && hpRatio > 0 && hpRatio < 0.3;

  return (
    <section className={`${CARD_CLASS} ${className ?? ''}`} aria-label={label}>
      <div className="flex items-start gap-3 sm:gap-4">
        <MonsterSvg monster={monster} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">{label}</h3>
            {!none && (
              <span className="px-2 py-0.5 rounded-full bg-[#0F4C45]/10 dark:bg-emerald-500/15 text-[#0F4C45] dark:text-emerald-300 text-[11px] font-black tabular-nums">
                Lv {level}
              </span>
            )}
          </div>
          <p lang="bn" className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {bangla}
          </p>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-snug mt-1.5">{detail}</p>

          {!none && (
            <div className="mt-3">
              <div className="flex items-center justify-between text-[11px] font-bold tabular-nums">
                <span className="text-slate-500 dark:text-slate-400">HP</span>
                <span className="text-slate-700 dark:text-slate-200">
                  {hp} / {maxHp}
                </span>
              </div>
              <div
                className="mt-1 h-3 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden"
                role="progressbar"
                aria-valuenow={hp}
                aria-valuemin={0}
                aria-valuemax={maxHp}
                aria-label="Monster HP"
              >
                <div
                  className="h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none"
                  style={{
                    width: `${hpRatio * 100}%`,
                    backgroundColor: nearDefeat ? REWARD_AMBER : hpRatio < 0.6 ? PINE_BRIGHT : PINE
                  }}
                />
              </div>
              {nearDefeat && (
                <p className="text-xs font-semibold mt-1.5" style={{ color: '#9B6314' }}>
                  Almost down — a few more clears finish it.
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <BarnabyReaction
          mood={none ? 'milestone' : nearDefeat ? 'streak' : 'idle'}
          message={
            none
              ? 'All clear. Go practise — new misses raise the next monster.'
              : nearDefeat
                ? 'It is wobbling. Finish it.'
                : state === 'boss'
                  ? 'Boss level. Small daily reviews — repeated mistakes hit double.'
                  : 'Every review hit counts. I will watch the HP.'
          }
          className="flex-1 min-w-[200px]"
        />
        {!none && onFight && (
          <button
            type="button"
            onClick={onFight}
            className="inline-flex items-center gap-2 min-h-[44px] px-5 rounded-xl bg-[#0F4C45] hover:bg-[#0B3A34] text-white text-sm font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45] focus-visible:ring-offset-2 dark:focus-visible:ring-emerald-400"
          >
            <Swords className="w-4 h-4" aria-hidden="true" />
            Fight — review mistakes
          </button>
        )}
      </div>
    </section>
  );
};

export default MistakeMonsterCard;
