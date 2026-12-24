import React, { useEffect, useState } from 'react';
import { BellRing, BellOff, MoonStar, Gauge } from 'lucide-react';
import {
  CATEGORY_LABELS,
  currentPushSubscription,
  fetchPushConfig,
  loadNotificationPrefs,
  NOTIFICATION_PREFS_EVENT,
  NotificationPrefs,
  pushSupported,
  ReminderCategory,
  saveNotificationPrefs,
  subscribeToPush,
  unsubscribeFromPush
} from '../../utils/notificationCenter';
import { getBrowserNotificationStatus } from '../../utils/streakReminderService';

interface Props { onShowToast?: (msg: string) => void }

export const NotificationSettingsPanel: React.FC<Props> = ({ onShowToast }) => {
  const [prefs, setPrefs] = useState<NotificationPrefs>(() => loadNotificationPrefs());
  const [pushConfigured, setPushConfigured] = useState<boolean | null>(null);
  const [hasSubscription, setHasSubscription] = useState(false);
  const [busy, setBusy] = useState(false);
  const permission = getBrowserNotificationStatus();

  useEffect(() => {
    const sync = () => setPrefs(loadNotificationPrefs());
    window.addEventListener(NOTIFICATION_PREFS_EVENT, sync);
    void fetchPushConfig().then((c) => setPushConfigured(c.configured));
    void currentPushSubscription().then(setHasSubscription);
    return () => window.removeEventListener(NOTIFICATION_PREFS_EVENT, sync);
  }, []);

  const update = (next: NotificationPrefs) => setPrefs(saveNotificationPrefs(next));

  const toggleCategory = (cat: ReminderCategory) =>
    update({ ...prefs, categories: { ...prefs.categories, [cat]: !prefs.categories[cat] } });

  const handlePushToggle = async () => {
    setBusy(true);
    try {
      const result = hasSubscription ? await unsubscribeFromPush() : await subscribeToPush();
      onShowToast?.(result.reason);
      setHasSubscription(await currentPushSubscription());
      setPrefs(loadNotificationPrefs());
    } finally { setBusy(false); }
  };

  return (
    <section aria-labelledby="notif-centre-heading" className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-4 bg-white dark:bg-[#11201E]">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-[#0F4C45]/10 dark:bg-[#1F8A70]/20 text-[#0F4C45] dark:text-[#F4A62A] flex items-center justify-center shrink-0">
          <BellRing className="w-5 h-5" aria-hidden />
        </div>
        <div>
          <h3 id="notif-centre-heading" className="text-sm font-bold text-slate-900 dark:text-white">Barnaby reminder centre</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Choose what Barnaby may nudge you about. Reminders respect quiet hours and your daily cap.
            {' '}Two different things: <strong>browser alerts</strong> fire on this device while BandSprint is open or installed; <strong>server push</strong> can arrive when the app is closed, but only if you enable push below and the server has push switched on.
            {pushConfigured === false && ' Server push is not switched on yet, so reminders arrive in-app / on this device while BandSprint is installed or open — we will not pretend otherwise.'}
            {pushConfigured === true && ' Server push is available on this deployment.'}
            {permission === 'denied' && ' Browser notifications are currently blocked in site settings.'}
          </p>
        </div>
      </div>

      <div className="grid sm:grid-cols-2 gap-2">
        {(Object.keys(CATEGORY_LABELS) as ReminderCategory[]).map((cat) => (
          <label key={cat} className="flex items-start gap-2.5 rounded-xl border border-slate-200 dark:border-slate-700 p-3 cursor-pointer min-h-[44px]">
            <input
              type="checkbox"
              checked={prefs.categories[cat]}
              onChange={() => toggleCategory(cat)}
              className="mt-0.5 w-4 h-4 accent-[#0F4C45]"
              aria-label={CATEGORY_LABELS[cat].en}
            />
            <span>
              <span className="block text-xs font-bold text-slate-900 dark:text-white">{CATEGORY_LABELS[cat].en} · {CATEGORY_LABELS[cat].bn}</span>
              <span className="block text-[11px] text-slate-500 dark:text-slate-400">{CATEGORY_LABELS[cat].hint}</span>
            </span>
          </label>
        ))}
      </div>

      <div className="grid sm:grid-cols-3 gap-3">
        <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 min-h-[44px]">
          <input type="checkbox" checked={prefs.quietHoursEnabled}
            onChange={(e) => update({ ...prefs, quietHoursEnabled: e.target.checked })}
            className="w-4 h-4 accent-[#0F4C45]" />
          <MoonStar className="w-4 h-4" aria-hidden /> Quiet hours
        </label>
        <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
          From
          <input type="time" value={prefs.quietStart} disabled={!prefs.quietHoursEnabled}
            onChange={(e) => update({ ...prefs, quietStart: e.target.value })}
            className="mt-1 block w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 text-sm" />
        </label>
        <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
          Until
          <input type="time" value={prefs.quietEnd} disabled={!prefs.quietHoursEnabled}
            onChange={(e) => update({ ...prefs, quietEnd: e.target.value })}
            className="mt-1 block w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 text-sm" />
        </label>
      </div>

      <label className="flex items-center gap-3 text-xs font-semibold text-slate-700 dark:text-slate-300">
        <Gauge className="w-4 h-4" aria-hidden />
        Max reminders per day
        <select
          value={prefs.maxPerDay}
          onChange={(e) => update({ ...prefs, maxPerDay: Number(e.target.value) })}
          className="min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 text-sm"
          aria-label="Maximum reminders per day"
        >
          {[1, 2, 3, 4, 6].map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </label>

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <button
          type="button"
          disabled={busy || !pushSupported()}
          onClick={handlePushToggle}
          aria-pressed={hasSubscription}
          className="min-h-[44px] px-4 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
        >
          {hasSubscription ? <BellOff className="w-4 h-4" aria-hidden /> : <BellRing className="w-4 h-4" aria-hidden />}
          {hasSubscription ? 'Turn off push on this device' : 'Enable push on this device'}
        </button>
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          {!pushSupported()
            ? 'This browser does not support Web Push; in-app reminders still work.'
            : hasSubscription
              ? 'This device has a live push subscription.'
              : 'Opt-in only. You can turn this off any time; nothing is sent without your permission.'}
        </p>
      </div>
    </section>
  );
};
