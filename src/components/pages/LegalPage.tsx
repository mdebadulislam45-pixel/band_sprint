import React, { useEffect } from 'react';
import { ArrowLeft, FileText, Lock, ShieldCheck } from 'lucide-react';
import { LegalContent, type LegalTab } from '../commercial/legalContent';
import { canonicalUrl } from '../../config/siteUrl';

const META: Record<LegalTab, { title: string; heading: string; description: string }> = {
  privacy: {
    title: 'Privacy Policy — BandSprint',
    heading: 'Privacy Policy',
    description: 'How BandSprint handles candidate credentials, speech recordings, local progress storage, deletion rights and security.',
  },
  terms: {
    title: 'Terms of Service — BandSprint',
    heading: 'Terms of Service',
    description: 'BandSprint terms for IELTS preparation practice, diagnostic AI band estimates, fair use, trademarks and free access.',
  },
};

/** Public legal page: rendered before App in main.tsx, public. */
export const LegalPage: React.FC<{ tab: LegalTab }> = ({ tab }) => {
  const meta = META[tab];
  useEffect(() => {
    document.title = meta.title;
    const setMeta = (selector: string, attr: string, value: string) => {
      document.querySelector(selector)?.setAttribute(attr, value);
    };
    setMeta('meta[name="description"]', 'content', meta.description);
    setMeta('meta[name="robots"]', 'content', 'index, follow');
    setMeta('meta[property="og:title"]', 'content', meta.title);
    setMeta('meta[property="og:description"]', 'content', meta.description);
    const canonical = canonicalUrl(`/${tab}`, import.meta.env.VITE_SITE_URL);
    setMeta('meta[property="og:url"]', 'content', canonical);
    setMeta('link[rel="canonical"]', 'href', canonical);
  }, [meta, tab]);

  return (
    <main className="min-h-dvh bg-[#F7F9F8] dark:bg-[#0B1514] text-[#0E1F1E] dark:text-[#EEF3F1] font-sans px-4 py-8 sm:py-12">
      <article className="mx-auto w-full min-w-0 max-w-3xl rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] shadow-sm p-5 sm:p-10">
        <a href="/" className="inline-flex min-h-[44px] items-center gap-2 text-sm font-bold text-[#0F4C45] dark:text-teal-300 hover:underline">
          <ArrowLeft className="w-4 h-4" /> BandSprint home
        </a>
        <header className="mt-4 flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-teal-50 dark:bg-teal-950 text-[#0F4C45] dark:text-teal-300 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <h1 className="text-2xl sm:text-3xl font-black break-words">{meta.heading}</h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">BandSprint™ Commercial Policies (v2.6) · Effective: 28 December 2026 · BandSprint Global</p>
          </div>
        </header>
        <nav aria-label="Legal pages" className="mt-6 flex flex-wrap gap-x-2 gap-y-1 border-b border-slate-100 dark:border-slate-800">
          <a href="/terms" aria-current={tab === 'terms' ? 'page' : undefined} className={`inline-flex min-h-[44px] items-center gap-1.5 px-3 text-sm font-bold border-b-2 ${tab === 'terms' ? 'border-[#0F4C45] text-[#0F4C45] dark:border-teal-300 dark:text-teal-300' : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-white'}`}>
            <FileText className="w-4 h-4" /> Terms of Service
          </a>
          <a href="/privacy" aria-current={tab === 'privacy' ? 'page' : undefined} className={`inline-flex min-h-[44px] items-center gap-1.5 px-3 text-sm font-bold border-b-2 ${tab === 'privacy' ? 'border-[#0F4C45] text-[#0F4C45] dark:border-teal-300 dark:text-teal-300' : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-white'}`}>
            <Lock className="w-4 h-4" /> Privacy Policy
          </a>
        </nav>
        <div className="mt-6 space-y-5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          <LegalContent tab={tab} />
        </div>
      </article>
    </main>
  );
};
