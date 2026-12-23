// @vitest-environment jsdom
// limelog#355 (LL-4): the old sheets are the kit's Sheet and FormSheet now.
// What that changes: Esc and Back close the sheet, a half-filled form asks
// first, and an invalid one says what is missing.
import { act, createElement } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLanguage } from '@/i18n';
import i18n from '@/i18n';
import { createRoot, type Root } from 'react-dom/client';
import type { ReactElement } from 'react';
import { click, enter, unmountWorkout } from '@/test/renderWorkout';
import { CardioLogModal } from './CardioLogModal';
import { JumpLogModal } from './JumpLogModal';
import { AddExerciseSheet } from './AddExerciseSheet';
import { useLogStore } from '@/store/logStore';

const confirm = vi.hoisted(() => vi.fn(async () => false));
vi.mock('@/components/confirmContext', () => ({ useConfirm: () => confirm }));

beforeAll(() => setLanguage('en'));
beforeEach(() => {
  confirm.mockClear();
  useLogStore.setState({ sessionLogs: [], jumpLogs: [] });
});
let root: Root;
async function mount(el: ReactElement) {
  root = createRoot(document.body.appendChild(document.createElement('div')));
  await act(async () => { root.render(el); });
}
afterEach(async () => {
  await act(async () => { root.unmount(); });
  await unmountWorkout();
});
const button = (text: string) =>
  [...document.body.querySelectorAll('button')].find((b) => b.textContent!.trim() === text)!;

const escape = () => act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
const save = (label: string) => click(button(label));

describe('log activity', () => {
  it('says what is missing and keeps the form', async () => {
    const onClose = vi.fn();
    await mount(createElement(CardioLogModal, { onClose }));
    await save(i18n.t('cardio.save'));
    expect(document.body.textContent).toContain('Enter a duration.');
    expect(useLogStore.getState().sessionLogs).toHaveLength(0);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('asks before a half-filled one is closed, not an untouched one', async () => {
    const onClose = vi.fn();
    await mount(createElement(CardioLogModal, { onClose }));
    await escape();
    expect([confirm.mock.calls.length, onClose.mock.calls.length]).toEqual([0, 1]);
    await enter(document.querySelector<HTMLInputElement>('#cardio-duration')!, '30');
    await escape();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps both types and every field', async () => {
    await mount(createElement(CardioLogModal, { onClose: () => {} }));
    const form = document.querySelector('.kit-form')!;
    for (const k of ['cardio.type', 'cardio.activityLabel', 'cardio.duration', 'cardio.whenDate', 'cardio.whenTime', 'cardio.notes']) {
      expect(form.textContent).toContain(i18n.t(k));
    }
    expect(form.textContent).toContain('Distance (km, optional)');
    await click(button(i18n.t('cardio.group.training')));
    expect(form.textContent).toContain(i18n.t('cardio.activity.martialArts'));
  });
});

describe('the other sheets', () => {
  it('a jump with no height says so', async () => {
    await mount(createElement(JumpLogModal, { onClose: () => {} }));
    await save(i18n.t('common.save'));
    expect(document.body.textContent).toContain('Enter a height.');
    expect(useLogStore.getState().jumpLogs).toHaveLength(0);
  });

  it('adding an exercise with no match says so, and Escape closes it', async () => {
    const onClose = vi.fn();
    await mount(createElement(AddExerciseSheet, { exercises: [], onPick: () => {}, onClose }));
    expect(document.querySelector('.kit-sheet')!.textContent).toContain(i18n.t('log.swapNoMatch'));
    await escape();
    expect(onClose).toHaveBeenCalled();
  });
});
