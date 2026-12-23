// @vitest-environment jsdom
// limelog#344: <input type="number"> drops a comma on a device set to English,
// so a typed "82,5" was saved as 825. Every number field takes a comma or a dot.
import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import i18n, { i18nReady } from '@/i18n';
import { ConfirmContext } from '@/components/confirmContext';
import { SessionExerciseRow } from '@/components/SessionExerciseRow';
import { PhaseList } from '@/components/PhaseList';
import { CardioLogModal } from '@/components/CardioLogModal';
import { JumpLogModal } from '@/components/JumpLogModal';
import { HeightCard } from '@/components/BodyScaleCards';
import { useProgramStore } from '@/store/programStore';
import { useLogStore } from '@/store/logStore';
import { useBodyMetricsStore } from '@/store/bodyMetricsStore';
import { useUserStore } from '@/store/userStore';
import {
  click, currentSets, enter, planned, renderWorkout, setRows, typeKeys, unmountWorkout,
} from '@/test/renderWorkout';

let root: Root | null = null;

beforeAll(async () => { await i18nReady; await i18n.changeLanguage('en'); });
afterEach(async () => {
  await act(async () => { root?.unmount(); });
  root = null;
  useUserStore.setState((s) => ({ profile: { ...s.profile, unitPreference: 'kg' } }));
  await unmountWorkout();
});

async function mount(el: ReactElement): Promise<HTMLElement> {
  const host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  await act(async () => { root!.render(createElement(ConfirmContext.Provider, { value: async () => true }, el)); });
  return host;
}

const byLabel = (host: HTMLElement, label: string) => host.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;

async function key(el: HTMLInputElement, name: string) {
  await act(async () => { el.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })); });
}

const button = (host: HTMLElement, text: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent!.trim() === text)!;

describe('the set row on an English device', () => {
  it.each([['typed', typeKeys], ['pasted', enter]] as const)('saves "82,5" %s as 82.5 and shows it', async (_, put) => {
    const host = await renderWorkout();
    const { weight } = setRows(host)[0];
    await put(weight, '82,5');
    expect(currentSets()[0].weightKg).toBe(82.5);
    expect(weight.value).toBe('82,5');
  });

  it('keeps a half-typed "82," and "82."', async () => {
    const host = await renderWorkout();
    const { weight } = setRows(host)[0];
    for (const text of ['82,', '82.']) {
      await enter(weight, text);
      expect(weight.value).toBe(text);
      expect(currentSets()[0].weightKg).toBe(82);
    }
  });

  it('takes a pasted unit', async () => {
    const host = await renderWorkout();
    const { weight } = setRows(host)[0];
    await enter(weight, '82.5 kg');
    expect(currentSets()[0].weightKg).toBe(82.5);
    expect(weight.value).toBe('82.5');
  });

  it('takes no letters, minus sign, exponent or second separator', async () => {
    const host = await renderWorkout();
    const { weight } = setRows(host)[0];
    await enter(weight, '82');
    for (const bad of ['82a', '-82', '1e5', '8.2.5', '+82']) {
      await enter(weight, bad);
      expect(weight.value).toBe('82');
      expect(currentSets()[0].weightKg).toBe(82);
    }
  });

  it.each([['the first planned row', false], ['a logged set', true]] as const)(
    'reads RPE "8,5" as 8.5 and never as 85 in %s', async (_, started) => {
      const host = await renderWorkout();
      if (started) await typeKeys(setRows(host)[0].weight, '60');
      const { rpe } = setRows(host)[0];
      await typeKeys(rpe, '8,5');
      expect(currentSets()[0].rpe).toBe(8.5);
      expect(rpe.value).toBe('8,5');
    });

  it('counts an RPE outside 6 to 10 as empty', async () => {
    const host = await renderWorkout();
    await typeKeys(setRows(host)[0].weight, '60');
    const { rpe } = setRows(host)[0];
    for (const [text, stored] of [['85', null], ['5', null], ['10', 10], ['6', 6]] as const) {
      await enter(rpe, text);
      expect(currentSets()[0].rpe).toBe(stored);
    }
    await enter(rpe, '85');
    await act(async () => { rpe.focus(); rpe.blur(); });
    expect(rpe.value).toBe('');
  });

  it.each([['the first planned row', false], ['a logged set', true]] as const)(
    'never turns "8,5" reps into 85 in %s', async (_, started) => {
      const host = await renderWorkout();
      if (started) await typeKeys(setRows(host)[0].weight, '60');
      const { reps } = setRows(host)[0];
      await typeKeys(reps, '8,5');
      expect(currentSets()[0].reps).toBe(8);
      expect(reps.value).toBe('8,');
    });

  it('steps with the arrow keys, inside the limits', async () => {
    const host = await renderWorkout();
    await typeKeys(setRows(host)[0].weight, '82,3');
    const { weight, rpe } = setRows(host)[0];
    await key(weight, 'ArrowUp');
    expect([weight.value, currentSets()[0].weightKg]).toEqual(['82.5', 82.5]);
    await key(weight, 'ArrowDown');
    expect(currentSets()[0].weightKg).toBe(82);
    await key(rpe, 'ArrowUp');
    expect(currentSets()[0].rpe).toBe(6);
    await key(rpe, 'ArrowDown');
    expect(currentSets()[0].rpe).toBe(6);
  });

  it('asks the phone for a decimal keyboard, and a whole one for reps', async () => {
    const host = await renderWorkout();
    const { weight, reps, rpe } = setRows(host)[0];
    expect([weight, reps, rpe].map((el) => el.inputMode)).toEqual(['decimal', 'numeric', 'decimal']);
  });
});

describe('the program editor', () => {
  async function editor() {
    const session = { id: 's-1', programId: 'p-1', phaseId: 'ph-1', name: 'Day A', dayOfWeek: 1, exercises: [planned()] };
    useProgramStore.setState({ programs: [{ id: 'p-1', name: 'Program', phases: [], sessions: [session] } as never] });
    // limelog#355: the row hands its changes to the form; here they go straight to the store.
    const host = await mount(createElement(SessionExerciseRow, {
      sessionExercise: planned(),
      onChange: (updates) => useProgramStore.getState().updateSessionExercise('s-1', planned().id, updates),
      onRemove: () => {},
    }));
    await click(host.querySelector('.se-row__name-btn')!);
    const [sets, , rpe, weight, rest] = [...host.querySelectorAll<HTMLInputElement>('.se-row__fields input')];
    const saved = () => useProgramStore.getState().programs[0].sessions[0].exercises[0];
    return { sets, rpe, weight, rest, saved };
  }

  it('reads the target RPE and weight with a comma', async () => {
    const { rpe, weight, saved } = await editor();
    await enter(rpe, '8,5');
    await enter(weight, '82,5');
    expect([saved().targetRpe, saved().targetWeight]).toEqual([8.5, 82.5]);
  });

  it('keeps a part of a set or a second out of the number', async () => {
    const { sets, rest, saved } = await editor();
    await enter(sets, '3,5');
    await enter(rest, '1,5');
    expect([saved().targetSets, saved().restSeconds]).toEqual([3, 1]);
  });

  it('keeps the last count of sets when the field is emptied (2.0.1)', async () => {
    const { sets, saved } = await editor();
    const before = saved().targetSets;
    expect(before).toBeGreaterThan(0);
    await enter(sets, '');
    expect(saved().targetSets).toBe(before);
    await enter(sets, '0');
    expect(saved().targetSets).toBe(before);
    await enter(sets, '5');
    expect(saved().targetSets).toBe(5);
  });

  it('does the same for a phase\'s weeks', async () => {
    useLogStore.setState({ sessionLogs: [] });
    const program = { id: 'p-1', name: 'Program', phases: [], sessions: [] } as never;
    useProgramStore.setState({ programs: [program] });
    const host = await mount(createElement(PhaseList, { program }));
    await click(button(host, i18n.t('program.addPhase')));
    const [start, end] = [...host.querySelectorAll<HTMLInputElement>('.phase-form__weeks input')];
    await enter(start, '1,5');
    await enter(end, '4.5');
    expect([start.value, end.value]).toEqual(['1,', '4.']);
  });
});

describe('the other decimal fields', () => {
  it('reads cardio minutes and distance with a comma', async () => {
    useLogStore.setState({ sessionLogs: [] });
    await mount(createElement(CardioLogModal, { onClose: () => {} }));
    const [minutes, distance] = [...document.querySelectorAll<HTMLInputElement>('.kit-form input[inputmode]')];
    await enter(minutes, '12,5');
    await enter(distance, '5,5');
    await click(button(document.body, i18n.t('cardio.save')));
    const [run] = useLogStore.getState().sessionLogs;
    expect([run.durationSeconds, run.distanceMeters]).toEqual([750, 5500]);
  });

  it('reads a jump height with a comma', async () => {
    useLogStore.setState({ jumpLogs: [] });
    await mount(createElement(JumpLogModal, { onClose: () => {} }));
    await enter(document.querySelector<HTMLInputElement>('#jump-height')!, '45,5');
    await click(button(document.body, i18n.t('common.save')));
    expect(useLogStore.getState().jumpLogs[0].heightCm).toBe(45.5);
  });

  it('reads a height in centimetres with a comma', async () => {
    useBodyMetricsStore.setState({ metrics: [] });
    const host = await mount(createElement(HeightCard));
    await enter(byLabel(host, i18n.t('body.height.title')), '178,4');
    await click(button(host, i18n.t('body.height.update')));
    expect(useBodyMetricsStore.getState().metrics[0].heightCm).toBe(178.4);
  });

  it('reads feet and inches, with a comma in the inches', async () => {
    useBodyMetricsStore.setState({ metrics: [] });
    useUserStore.setState((s) => ({ profile: { ...s.profile, unitPreference: 'lb' } }));
    const host = await mount(createElement(HeightCard));
    await enter(byLabel(host, i18n.t('body.height.ft')), '5');
    await enter(byLabel(host, i18n.t('body.height.in')), '10,5');
    await click(button(host, i18n.t('body.height.update')));
    expect(useBodyMetricsStore.getState().metrics[0].heightCm).toBe(179.1);
  });
});

describe('the sources', () => {
  it('hold no <input type="number">', () => {
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? files(join(dir, e.name)) : /(?<!\.test)\.tsx$/.test(e.name) ? [join(dir, e.name)] : []);
    const found = files('src').filter((f) => /<\w+[^<>]*\stype=["']number["']/.test(readFileSync(f, 'utf8')));
    expect(found).toEqual([]);
  });
});
