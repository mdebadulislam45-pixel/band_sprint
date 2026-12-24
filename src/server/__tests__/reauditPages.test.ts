import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isReminderDue, type ReminderScheduleRecord } from '../pushService.ts';

const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), 'utf8');

test('server reminder due logic: time, day, once-per-day, disabled', () => {
  const base: ReminderScheduleRecord = {
    userId: 'u1', enabled: true, time: '20:00', daysOfWeek: [], timezone: 'Asia/Dhaka', updatedAt: 0
  };
  // 2026-12-24T15:00Z = 21:00 Dhaka -> due
  assert.equal(isReminderDue(base, new Date('2026-12-24T15:00:00Z')), true);
  // 13:00Z = 19:00 Dhaka -> not yet
  assert.equal(isReminderDue(base, new Date('2026-12-24T13:00:00Z')), false);
  assert.equal(isReminderDue({ ...base, enabled: false }, new Date('2026-12-24T15:00:00Z')), false);
  assert.equal(isReminderDue({ ...base, lastSentDateKey: '2026-12-24' }, new Date('2026-12-24T15:00:00Z')), false);
});

test('fake candidate identity removed; exam palette 44px', () => {
  for (const f of ['src/components/cdielts/CDIELTSExamMode.tsx', 'src/components/cdielts/PreExamHardwareCheck.tsx', 'src/components/cdielts/SprintTRFModal.tsx']) {
    assert.ok(!read(f).includes('482910'), f);
  }
  assert.ok(read('src/components/cdielts/CDIELTSExamMode.tsx').includes('min-w-[44px] min-h-[44px]'));
});

test('phone Save/OTP gated on valid+consent; coaches in nav; scroll padding', () => {
  const phone = read('src/components/profile/PhoneNumberCard.tsx');
  assert.ok(phone.includes('!normalized?.valid || !consent'));
  assert.ok(phone.includes('tick the consent box before we send an SMS'));
  assert.ok(read('src/components/navigation/DesktopSidebar.tsx').includes('/learn/coaches'));
  assert.ok(read('src/components/navigation/MobileSidebarDrawer.tsx').includes('/learn/coaches'));
  assert.ok(read('src/index.css').includes('scroll-padding-top'));
  assert.ok(read('src/components/common/LoadingStates.tsx').includes('PAGE_LOADER_DELAY_MS'));
});
