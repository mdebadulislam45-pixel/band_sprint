import React from 'react';

/**
 * Flat 2D partner avatars — each partner a distinct person (age, gender,
 * ethnicity, hair, accessories) matching personality/voice. Pure SVG, no
 * image assets. Animated states: speaking (mouth), listening (pulse ring +
 * tilt), idle (blink).
 */
export interface AvatarSpec {
  skin: string; hair: string; hairStyle: 'bob' | 'short' | 'ponytail' | 'curly' | 'long' | 'bun' | 'bald' | 'greyShort';
  outfit: string; accent: string; glasses?: boolean; beard?: string; freckles?: boolean;
  wrinkles?: boolean; earrings?: boolean; bg: string; ageLabel: string;
}

export const PARTNER_AVATARS: Record<string, AvatarSpec> = {
  clara:       { skin: '#F2C9A4', hair: '#5B3A29', hairStyle: 'bob', outfit: '#0F766E', accent: '#F4A62A', glasses: true, bg: '#CCFBF1', ageLabel: 'woman, 30s' },
  arthur:      { skin: '#E8B48C', hair: '#9CA3AF', hairStyle: 'greyShort', outfit: '#1F2937', accent: '#DC2626', glasses: true, beard: '#9CA3AF', wrinkles: true, bg: '#E5E7EB', ageLabel: 'man, 60s' },
  natasha:     { skin: '#FFD9B3', hair: '#E8B33D', hairStyle: 'ponytail', outfit: '#F59E0B', accent: '#0F766E', freckles: true, bg: '#FEF3C7', ageLabel: 'woman, 20s' },
  william:     { skin: '#D99E6A', hair: '#3B2416', hairStyle: 'short', outfit: '#0369A1', accent: '#FDE68A', beard: '#3B2416', bg: '#E0F2FE', ageLabel: 'man, 30s' },
  aria:        { skin: '#8D5524', hair: '#1F130C', hairStyle: 'curly', outfit: '#7C3AED', accent: '#FDE68A', earrings: true, bg: '#EDE9FE', ageLabel: 'woman, 20s' },
  christopher: { skin: '#C68642', hair: '#111827', hairStyle: 'short', outfit: '#3730A3', accent: '#F4A62A', glasses: true, bg: '#E0E7FF', ageLabel: 'man, 20s' },
  emily:       { skin: '#FFE0C2', hair: '#B34724', hairStyle: 'long', outfit: '#15803D', accent: '#FDE68A', freckles: true, bg: '#DCFCE7', ageLabel: 'woman, 30s' },
  reginald:    { skin: '#EFC39B', hair: '#F3F4F6', hairStyle: 'bald', outfit: '#57534E', accent: '#B45309', glasses: true, beard: '#F3F4F6', wrinkles: true, bg: '#F5F5F4', ageLabel: 'man, 70s' },
  nasrin:      { skin: '#B07A4B', hair: '#1C1008', hairStyle: 'bun', outfit: '#BE123C', accent: '#F4A62A', earrings: true, bg: '#FFE4E6', ageLabel: 'woman, 40s' },
};

export type AvatarState = 'idle' | 'speaking' | 'listening';

export const PartnerAvatar: React.FC<{
  partnerId: string; name: string; state?: AvatarState; size?: number;
}> = ({ partnerId, name, state = 'idle', size = 88 }) => {
  const a = PARTNER_AVATARS[partnerId] || PARTNER_AVATARS.clara;
  const speaking = state === 'speaking';
  const listening = state === 'listening';
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }}
      role="img" aria-label={`${name}, ${a.ageLabel}${speaking ? ', speaking' : listening ? ', listening' : ''}`}>
      {listening && (
        <span aria-hidden className="absolute inset-0 rounded-full animate-ping opacity-30"
          style={{ background: a.accent }} />
      )}
      <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden
        className={listening ? 'relative -rotate-2 transition-transform' : 'relative transition-transform'}>
        <circle cx="50" cy="50" r="49" fill={a.bg} />
        {/* outfit / shoulders */}
        <path d="M14 100 Q18 74 50 72 Q82 74 86 100 Z" fill={a.outfit} />
        <path d="M42 73 L50 84 L58 73 L54 72 L50 78 L46 72 Z" fill={a.accent} />
        {/* neck + face */}
        <rect x="44" y="60" width="12" height="14" rx="5" fill={a.skin} />
        <ellipse cx="50" cy="44" rx="21" ry="24" fill={a.skin} />
        {/* ears + earrings */}
        <circle cx="29" cy="46" r="4" fill={a.skin} /><circle cx="71" cy="46" r="4" fill={a.skin} />
        {a.earrings && (<><circle cx="29" cy="52" r="2.2" fill="#F4A62A" /><circle cx="71" cy="52" r="2.2" fill="#F4A62A" /></>)}
        {/* hair styles */}
        {a.hairStyle === 'bob' && <path d="M27 48 Q24 16 50 15 Q76 16 73 48 L68 58 Q70 30 50 28 Q30 30 32 58 Z" fill={a.hair} />}
        {a.hairStyle === 'short' && <path d="M29 40 Q28 17 50 16 Q72 17 71 40 Q64 26 50 26 Q36 26 29 40Z" fill={a.hair} />}
        {a.hairStyle === 'greyShort' && <path d="M29 38 Q30 16 50 15 Q70 16 71 38 Q62 24 50 24 Q38 24 29 38Z" fill={a.hair} />}
        {a.hairStyle === 'ponytail' && (<><path d="M29 40 Q28 16 50 15 Q72 16 71 40 Q63 25 50 25 Q37 25 29 40Z" fill={a.hair} /><path d="M70 22 Q84 34 80 62 Q74 66 71 58 Q74 36 66 26Z" fill={a.hair} /></>)}
        {a.hairStyle === 'curly' && (<g fill={a.hair}>{[[32,30],[40,20],[52,17],[64,21],[70,32],[28,42],[72,44]].map(([x,y],i)=><circle key={i} cx={x} cy={y} r={9} />)}</g>)}
        {a.hairStyle === 'long' && <path d="M26 78 Q22 16 50 14 Q78 16 74 78 L66 78 Q70 30 50 27 Q30 30 34 78Z" fill={a.hair} />}
        {a.hairStyle === 'bun' && (<><circle cx="50" cy="13" r="8" fill={a.hair} /><path d="M29 40 Q29 17 50 16 Q71 17 71 40 Q63 25 50 25 Q37 25 29 40Z" fill={a.hair} /></>)}
        {a.hairStyle === 'bald' && (<><path d="M29 44 Q27 30 34 22 L37 30 Q32 36 33 46Z" fill={a.hair} /><path d="M71 44 Q73 30 66 22 L63 30 Q68 36 67 46Z" fill={a.hair} /></>)}
        {/* beard */}
        {a.beard && <path d="M33 50 Q36 72 50 73 Q64 72 67 50 Q62 62 50 62 Q38 62 33 50Z" fill={a.beard} />}
        {/* wrinkles */}
        {a.wrinkles && (<g stroke="#00000033" strokeWidth="1.2" fill="none"><path d="M38 32 Q50 29 62 32" /><path d="M36 54 Q40 57 43 56" /><path d="M64 54 Q60 57 57 56" /></g>)}
        {a.freckles && (<g fill="#B4530988">{[[38,52],[42,54],[58,54],[62,52],[50,53]].map(([x,y],i)=><circle key={i} cx={x} cy={y} r="1.1" />)}</g>)}
        {/* eyes (blink via scaleY animation) */}
        <g className="partner-avatar-eyes" fill="#1F2937">
          <ellipse cx="42" cy="45" rx="2.6" ry="3.2" /><ellipse cx="58" cy="45" rx="2.6" ry="3.2" />
        </g>
        <path d="M37 39 Q42 37 47 39" stroke={a.hair} strokeWidth="2" fill="none" strokeLinecap="round" />
        <path d="M53 39 Q58 37 63 39" stroke={a.hair} strokeWidth="2" fill="none" strokeLinecap="round" />
        <path d="M50 47 Q52 52 49 54" stroke="#00000044" strokeWidth="1.4" fill="none" strokeLinecap="round" />
        {a.glasses && (<g stroke="#374151" strokeWidth="2" fill="none"><circle cx="42" cy="45" r="8" /><circle cx="58" cy="45" r="8" /><path d="M50 45 L50 45 M34 43 L29 41 M66 43 L71 41" /></g>)}
        {/* mouth: animated when speaking */}
        {speaking ? (
          <ellipse cx="50" cy="60" rx="5" ry="4" fill="#7F1D1D" className="partner-avatar-mouth" />
        ) : (
          <path d="M43 59 Q50 64 57 59" stroke="#9A3412" strokeWidth="2.4" fill="none" strokeLinecap="round" />
        )}
        <circle cx="36" cy="55" r="3.4" fill="#F472B633" /><circle cx="64" cy="55" r="3.4" fill="#F472B633" />
      </svg>
      <style>{`
        .partner-avatar-mouth{transform-origin:50px 60px;animation:pa-talk .28s ease-in-out infinite alternate}
        @keyframes pa-talk{from{transform:scaleY(.35)}to{transform:scaleY(1.15)}}
        .partner-avatar-eyes{transform-origin:50px 45px;animation:pa-blink 4.2s infinite}
        @keyframes pa-blink{0%,92%,100%{transform:scaleY(1)}95%{transform:scaleY(.08)}}
        @media (prefers-reduced-motion: reduce){.partner-avatar-mouth,.partner-avatar-eyes{animation:none}}
      `}</style>
    </span>
  );
};
