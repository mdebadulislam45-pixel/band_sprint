import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Share2 } from 'lucide-react';
import {
  deriveShareCardData,
  REWARD_AMBER,
  type ShareCardData,
  type ShareCardInput
} from '../../utils/creativeBundle';
import { CARD_CLASS, PINE } from './shared';

export interface ShareProgressCardProps {
  data: ShareCardInput;
  className?: string;
}

type Lang = 'en' | 'bn';

type CardView = ShareCardData;

/** Simple flat Barnaby (purple fox/cat) from shapes only — no image fetch. */
function drawBarnaby(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  const fur = '#7C5CBF';
  const furDark = '#5E439E';
  const cream = '#F3EAFB';
  ctx.save();
  // ears
  ctx.fillStyle = furDark;
  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(cx + dir * r * 0.55, cy - r * 0.55);
    ctx.lineTo(cx + dir * r * 0.95, cy - r * 1.25);
    ctx.lineTo(cx + dir * r * 0.15, cy - r * 0.95);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#F4A62A';
    ctx.beginPath();
    ctx.moveTo(cx + dir * r * 0.52, cy - r * 0.68);
    ctx.lineTo(cx + dir * r * 0.8, cy - r * 1.08);
    ctx.lineTo(cx + dir * r * 0.28, cy - r * 0.88);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = furDark;
  }
  // head
  ctx.fillStyle = fur;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  // muzzle
  ctx.fillStyle = cream;
  ctx.beginPath();
  ctx.ellipse(cx, cy + r * 0.38, r * 0.52, r * 0.4, 0, 0, Math.PI * 2);
  ctx.fill();
  // eyes (happy arcs)
  ctx.strokeStyle = '#2A1B4A';
  ctx.lineWidth = r * 0.09;
  ctx.lineCap = 'round';
  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(cx + dir * r * 0.38, cy - r * 0.08, r * 0.17, Math.PI * 1.08, Math.PI * 1.92);
    ctx.stroke();
  }
  // nose + mouth
  ctx.fillStyle = '#2A1B4A';
  ctx.beginPath();
  ctx.ellipse(cx, cy + r * 0.26, r * 0.13, r * 0.09, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#2A1B4A';
  ctx.lineWidth = r * 0.06;
  ctx.beginPath();
  ctx.arc(cx, cy + r * 0.34, r * 0.2, Math.PI * 0.15, Math.PI * 0.85);
  ctx.stroke();
  // amber star badge (reward)
  ctx.fillStyle = REWARD_AMBER;
  ctx.beginPath();
  const sx = cx + r * 0.78;
  const sy = cy + r * 0.72;
  const sr = r * 0.3;
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? sr : sr * 0.45;
    const ang = (Math.PI / 5) * i - Math.PI / 2;
    const x = sx + Math.cos(ang) * rad;
    const y = sy + Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const trial = current ? `${current} ${word}` : word;
    if (ctx.measureText(trial).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = trial;
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [text];
}

function drawCard(canvas: HTMLCanvasElement, view: CardView) {
  const S = 1080;
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const font = (weight: number, px: number) =>
    `${weight} ${px}px system-ui, -apple-system, "Segoe UI", "Noto Sans Bengali", sans-serif`;

  // Pine background + amber reward frame accents
  ctx.fillStyle = PINE;
  ctx.fillRect(0, 0, S, S);
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  ctx.beginPath();
  ctx.arc(S - 120, 90, 340, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(60, S - 60, 260, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = REWARD_AMBER;
  ctx.lineWidth = 10;
  ctx.strokeRect(36, 36, S - 72, S - 72);

  drawBarnaby(ctx, S / 2, 250, 110);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = font(800, 64);
  let y = 470;
  for (const line of wrapText(ctx, view.title, S - 220)) {
    ctx.fillText(line, S / 2, y);
    y += 76;
  }

  if (view.bandLine) {
    y += 6;
    ctx.font = font(800, 52);
    const w = Math.min(S - 200, ctx.measureText(view.bandLine).width + 72);
    ctx.fillStyle = REWARD_AMBER;
    ctx.beginPath();
    ctx.roundRect(S / 2 - w / 2, y - 58, w, 84, 42);
    ctx.fill();
    ctx.fillStyle = '#3A2703';
    ctx.fillText(view.bandLine, S / 2, y + 2);
    y += 84;
  }

  y += 34;
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.font = font(600, 42);
  for (const line of view.lines.slice(0, 6)) {
    for (const wrapped of wrapText(ctx, line, S - 240)) {
      if (y > S - 170) break;
      ctx.fillText(wrapped, S / 2, y);
      y += 58;
    }
  }

  ctx.fillStyle = REWARD_AMBER;
  ctx.font = font(800, 40);
  ctx.fillText(view.footer, S / 2, S - 84);
}

/**
 * Share Progress Card — 1080×1080 PNG rendered on canvas from
 * deriveShareCardData. No external image fetch; Barnaby is drawn
 * from shapes. A null bandLine is omitted (never a fake band).
 */
export const ShareProgressCard: React.FC<ShareProgressCardProps> = ({ data, className }) => {
  const [lang, setLang] = useState<Lang>(data.lang ?? 'en');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [shareNote, setShareNote] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const view = useMemo<CardView>(() => deriveShareCardData({ ...data, lang }), [data, lang]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    drawCard(canvas, view);
    setPreviewUrl(canvas.toDataURL('image/png'));
  }, [view]);

  const getBlob = useCallback(
    () =>
      new Promise<Blob | null>((resolve) => {
        const canvas = canvasRef.current;
        if (!canvas) return resolve(null);
        drawCard(canvas, view);
        canvas.toBlob((b) => resolve(b), 'image/png');
      }),
    [view]
  );

  const download = useCallback(async () => {
    const blob = await getBlob();
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'bandsprint-progress.png';
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  }, [getBlob]);

  const share = useCallback(async () => {
    setShareNote(null);
    const blob = await getBlob();
    if (!blob) return;
    const file = new File([blob], 'bandsprint-progress.png', { type: 'image/png' });
    const nav = navigator as Navigator & {
      canShare?: (d: { files: File[] }) => boolean;
    };
    if (nav.share && nav.canShare?.({ files: [file] })) {
      try {
        await nav.share({ files: [file], title: view.title, text: view.title });
        return;
      } catch {
        /* user cancelled or share failed — fall back to download */
      }
    }
    await download();
    setShareNote(
      lang === 'bn'
        ? 'শেয়ার করা যায়নি — PNG ডাউনলোড হয়েছে, সেখান থেকে পাঠান।'
        : 'Sharing is not available here — PNG downloaded instead.'
    );
  }, [getBlob, download, view.title, lang]);

  return (
    <section className={`${CARD_CLASS} ${className ?? ''}`} aria-label="Share your progress">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
          {lang === 'bn' ? <span lang="bn">অগ্রগতি শেয়ার করুন</span> : 'Share your progress'}
        </h3>
        <div className="flex rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden" role="group" aria-label="Card language">
          {(['en', 'bn'] as Lang[]).map((l) => (
            <button
              key={l}
              type="button"
              aria-pressed={lang === l}
              onClick={() => setLang(l)}
              className={`min-h-[44px] px-4 text-sm font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0F4C45] dark:focus-visible:ring-emerald-400 ${
                lang === l
                  ? 'bg-[#0F4C45] text-white'
                  : 'bg-slate-50 dark:bg-slate-900/40 text-slate-600 dark:text-slate-300'
              }`}
            >
              {l === 'en' ? 'English' : <span lang="bn">বাংলা</span>}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-4 flex justify-center">
        {previewUrl ? (
          <img
            src={previewUrl}
            alt={view.title}
            className="w-full max-w-[360px] aspect-square rounded-2xl border border-slate-200 dark:border-slate-800"
          />
        ) : (
          <div className="w-full max-w-[360px] aspect-square rounded-2xl bg-slate-100 dark:bg-slate-900 animate-pulse motion-reduce:animate-none" />
        )}
      </div>
      <canvas ref={canvasRef} className="hidden" aria-hidden="true" />

      <div className="mt-4 flex flex-wrap gap-2 justify-center">
        <button
          type="button"
          onClick={share}
          className="inline-flex items-center gap-2 min-h-[44px] px-6 rounded-xl bg-[#0F4C45] hover:bg-[#0B3A34] text-white text-sm font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45] focus-visible:ring-offset-2 dark:focus-visible:ring-emerald-400"
        >
          <Share2 className="w-4 h-4" aria-hidden="true" />
          {lang === 'bn' ? <span lang="bn">শেয়ার</span> : 'Share'}
        </button>
        <button
          type="button"
          onClick={download}
          className="inline-flex items-center gap-2 min-h-[44px] px-6 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/40 text-slate-800 dark:text-slate-100 text-sm font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45] dark:focus-visible:ring-emerald-400"
        >
          <Download className="w-4 h-4" aria-hidden="true" />
          {lang === 'bn' ? <span lang="bn">PNG ডাউনলোড</span> : 'Download PNG'}
        </button>
      </div>
      {shareNote && (
        <p className="text-xs text-slate-500 dark:text-slate-400 text-center mt-2" role="status">
          {shareNote}
        </p>
      )}
    </section>
  );
};

export default ShareProgressCard;
