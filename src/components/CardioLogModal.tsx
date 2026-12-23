// v1.9 (Item 4) — logging a run, ride or swim.
// v1.10 — and a basketball practice, a match, a dojo session. Same form,
// because the shape a training session needs is the shape this already had:
// duration, no sets, optional notes. The group toggle exists so training is
// not filed as "Cardio: other" — that stored a practice inside the cardio
// statistics, which is a different claim about the session than the user made.
//
// Deliberately not the workout logger with a type tag bolted on. That screen is
// built around sets and reps, and a run has neither — it has a duration and
// sometimes a distance. This is its own small form: pick the activity, say how
// long, optionally how far, save. There is no in-progress state to enter,
// because cardio is recorded after the fact rather than lived through in the
// app.
//
// Distance is shown only for activities where it means something. A basketball
// game has a duration but no sensible distance, so the field disappears rather
// than sitting there as an empty box the user has to decide about.

import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLogStore } from '@/store/logStore';
import { isFutureMoment, localParts, momentFromLocal } from '@/lib/sessionMoment';
import { useUserStore } from '@/store/userStore';
import {
  ACTIVITY_GROUPS,
  ACTIVITIES_BY_GROUP,
  activityTakesDistance,
  type ActivityGroup,
  type CardioActivity,
} from '@/types/logging';
import { FormSheet } from '@/components/kit/FormSheet';
import { ChipGroup, Field, TextField } from '@/components/kit/Form';
import { DateField } from '@/components/kit/DateField';
import { NumberTextInput } from '@/components/NumberInput';
import { showMessage } from '@/components/undo';
import { parseNumberText } from '@/utils/numberText';

interface Props {
  onClose: () => void;
}

export function CardioLogModal({ onClose }: Props) {
  const { t } = useTranslation();
  const { logCardio } = useLogStore();
  const unit = useUserStore((s) => s.profile.unitPreference);

  const [group, setGroup] = useState<ActivityGroup>('cardio');
  const [activity, setActivity] = useState<CardioActivity>('run');

  // Switching group moves the selection to that group's first entry rather
  // than keeping a now-hidden one. Leaving it would let someone switch to
  // Training, see nothing selected, hit Save and store a run.
  const pickGroup = (g: ActivityGroup) => {
    if (g === group) return;
    setGroup(g);
    setActivity(ACTIVITIES_BY_GROUP[g][0]);
  };
  const [minutes, setMinutes] = useState('');
  const [distance, setDistance] = useState('');
  const [notes, setNotes] = useState('');
  // v1.19 (LL#103) — when it happened, defaulting to now. Yesterday's run can
  // be logged on yesterday; a future one cannot be logged at all.
  const [opened] = useState(() => localParts(new Date()));
  const [date, setDate] = useState(opened.date);
  const [time, setTime] = useState(opened.time);
  const [tried, setTried] = useState(false);
  const when = momentFromLocal(date, time);
  const inFuture = when !== null && isFutureMoment(when);

  const showsDistance = activityTakesDistance(activity);
  // Imperial users think in miles, metric users in kilometres — the same
  // preference that already drives kg vs lb. See formatDistance.
  const distanceUnit = unit === 'lb' ? 'mi' : 'km';
  const mins = parseNumberText(minutes) ?? 0;
  const noDuration = tried && mins <= 0;
  const dirty = Boolean(minutes || distance || notes)
    || activity !== 'run' || date !== opened.date || time !== opened.time;

  function handleSave() {
    setTried(true);
    if (mins <= 0 || when === null || inFuture) return false;
    const dist = parseNumberText(distance) ?? 0;
    logCardio({
      activityType: activity,
      durationSeconds: Math.round(mins * 60),
      // Stored in metres regardless of what was typed, so the database has one
      // unit and only the display layer ever converts.
      distanceMeters:
        showsDistance && dist > 0
          ? Math.round(dist * (unit === 'lb' ? 1609.344 : 1000))
          : undefined,
      notes: notes.trim() || undefined,
      when,
    });
    onClose();
    showMessage('cardio.added');
    return true;
  }

  return (
    <FormSheet title={t('cardio.title')} dirty={dirty} onClose={onClose} onSubmit={handleSave} submitLabel={t('cardio.save')}>
      <ChipGroup
        label={t('cardio.type')}
        value={group}
        onChange={pickGroup}
        options={ACTIVITY_GROUPS.map((g) => ({ value: g, label: t(`cardio.group.${g}`) }))}
      />
      {/* `cardio.activity` is the namespace holding the activity names, so
          the field's own label is a separate key rather than a collision. */}
      <ChipGroup
        label={t('cardio.activityLabel')}
        value={activity}
        onChange={setActivity}
        options={ACTIVITIES_BY_GROUP[group].map((a) => ({ value: a, label: t(`cardio.activity.${a}`) }))}
      />
      <Field label={t('cardio.duration')} htmlFor="cardio-duration" error={noDuration ? t('cardio.enterDuration') : null}>
        <NumberTextInput
          id="cardio-duration"
          className="kit-input"
          inputMode="numeric"
          min={1}
          step={1}
          value={minutes}
          onText={setMinutes}
          placeholder={t('cardio.durationPh')}
          aria-invalid={noDuration || undefined}
          data-autofocus
        />
      </Field>
      {showsDistance && (
        <Field label={t('cardio.distance', { unit: distanceUnit })} htmlFor="cardio-distance">
          <NumberTextInput id="cardio-distance" className="kit-input" step={0.1} value={distance} onText={setDistance} />
        </Field>
      )}
      <DateField label={t('cardio.whenDate')} value={date} max={opened.date} onChange={setDate} />
      <TextField
        type="time"
        label={t('cardio.whenTime')}
        value={time}
        onChange={setTime}
        error={inFuture ? t('cardio.whenFuture') : tried && when === null ? t('cardio.enterTime') : null}
      />
      <TextField multiline label={t('cardio.notes')} value={notes} onChange={setNotes} placeholder={t('cardio.notesPh')} />
    </FormSheet>
  );
}
