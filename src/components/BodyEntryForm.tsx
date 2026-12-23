// v1.24 polish (Consistency Check E4): the Body log entry, as a full-screen
// form. It replaces the ten-field inline form on the Body page. Ranges are
// helper text, not placeholders; the date is the kit's localised DateField;
// "Fields to track" (was the Track chip card above the page) lives here, and
// a change to it is saved at once, as the chips did.
//
// The save rules are unchanged from BodyMetricsPanel (v1.19 LL#104, v1.22
// limelog#127): a field still showing the loaded value keeps the stored one,
// out-of-range values stop the save, and an empty entry is not saved.

import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormSheet } from '@/components/kit/FormSheet';
import { TextField, ChipGroup, Field } from '@/components/kit/Form';
import { Camera, ImageIcon, Trash2 } from 'lucide-react';
import { useProgressPhoto } from '@/components/useProgressPhoto';
import { formatDayKey } from '@/utils/helpers';
import { DateField } from '@/components/kit/DateField';
import { useBodyMetricsStore } from '@/store/bodyMetricsStore';
import { useUnitSystem } from '@/store/unitSystem';
import type { BodyMetric, BodyMetricsPrefs } from '@/types/bodyMetrics';
import { kgToLb, lbToKg, cmToIn, inToCm } from '@/types/bodyMetrics';
import { SCALE_METRICS, parseScaleInput, scaleToInput, scaleUnit, type ScaleKey } from '@/lib/bodyScale';
import { formatNumber } from '@/utils/numberFormat';
import { localDateKey } from '@/utils/localDate';

const todayLocalIso = () => localDateKey(new Date());

type TrackKey = 'trackChest' | 'trackWaist' | 'trackHips' | 'trackArms' | 'trackLegs' | 'trackScale';
const TRACK_OPTIONS: { key: TrackKey; labelKey: string }[] = [
  { key: 'trackChest', labelKey: 'body.chest' },
  { key: 'trackWaist', labelKey: 'body.waist' },
  { key: 'trackHips', labelKey: 'body.hips' },
  { key: 'trackArms', labelKey: 'body.arms' },
  { key: 'trackLegs', labelKey: 'body.legs' },
  // v1.19 (LL#104) — one chip for the whole smart-scale group.
  { key: 'trackScale', labelKey: 'body.scale.chip' },
];

type Girth = 'chest' | 'waist' | 'hips' | 'arms' | 'legs';
const GIRTHS: { field: Girth; track: TrackKey }[] = [
  { field: 'chest', track: 'trackChest' },
  { field: 'waist', track: 'trackWaist' },
  { field: 'hips', track: 'trackHips' },
  { field: 'arms', track: 'trackArms' },
  { field: 'legs', track: 'trackLegs' },
];

interface FormState {
  date: string;
  weight: string;
  chest: string;
  waist: string;
  hips: string;
  arms: string;
  legs: string;
  scale: Record<ScaleKey, string>;
  notes: string;
}

const emptyForm = (date: string): FormState => ({
  date,
  weight: '',
  chest: '',
  waist: '',
  hips: '',
  arms: '',
  legs: '',
  scale: Object.fromEntries(SCALE_METRICS.map((m) => [m.key, ''])) as Record<ScaleKey, string>,
  notes: '',
});

// v1.22 (limelog#127) — the server's limits (body_metrics CHECKs).
const LIMITS = { weightKg: 500, chestCm: 300, waistCm: 300, hipsCm: 300, armsCm: 200, legsCm: 200 } as const;
type Basic = keyof typeof LIMITS;
const FIELD: Record<Basic, 'weight' | Girth> = {
  weightKg: 'weight', chestCm: 'chest', waistCm: 'waist', hipsCm: 'hips', armsCm: 'arms', legsCm: 'legs',
};
// The usual adult range, shown as helper text only (not a limit).
const USUAL_KG = { min: 40, max: 200 };

type Errors = Partial<Record<'weight' | Girth | ScaleKey, string>>;

const WEIGHT_FIELD_ID = 'body-entry-weight';

export function BodyEntryForm({ date, onClose }: { date?: string; onClose: () => void }) {
  const { t } = useTranslation();
  const metrics = useBodyMetricsStore((s) => s.metrics);
  const prefs = useBodyMetricsStore((s) => s.prefs);
  const addOrUpdate = useBodyMetricsStore((s) => s.addOrUpdate);
  const updatePrefs = useBodyMetricsStore((s) => s.updatePrefs);
  const unit = useUnitSystem();
  const isImperial = unit === 'imperial';

  const toForm = (row: BodyMetric): FormState => {
    const len = (cm?: number) => (cm != null ? String(isImperial ? cmToIn(cm).toFixed(1) : cm) : '');
    return {
      date: row.date,
      weight: row.weightKg != null ? String(isImperial ? kgToLb(row.weightKg).toFixed(1) : row.weightKg) : '',
      chest: len(row.chestCm),
      waist: len(row.waistCm),
      hips: len(row.hipsCm),
      arms: len(row.armsCm),
      legs: len(row.legsCm),
      scale: Object.fromEntries(SCALE_METRICS.map((m) => [m.key, scaleToInput(m, row[m.key], unit)])) as Record<ScaleKey, string>,
      notes: row.notes ?? '',
    };
  };
  const loadFor = (d: string): { row: BodyMetric; form: FormState } | null => {
    const row = metrics.find((m) => m.date === d);
    return row ? { row, form: toForm(row) } : null;
  };

  // v1.22 (limelog#127) — the entry loaded for editing, as stored and as its
  // fields showed it, so an imperial edit doesn't round through lb each save.
  const [loaded, setLoaded] = useState(() => loadFor(date ?? todayLocalIso()));
  const [form, setForm] = useState<FormState>(() => loaded?.form ?? emptyForm(date ?? todayLocalIso()));
  const [errors, setErrors] = useState<Errors>({});
  const [initial] = useState(form);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);

  // The "Add body measurement" launcher shortcut lands on the weight field.
  useEffect(() => {
    document.getElementById(WEIGHT_FIELD_ID)?.focus({ preventScroll: true });
  }, []);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => {
    setErrors({});
    setForm((f) => ({ ...f, [k]: v }));
  };

  const pickDate = (d: string) => {
    setErrors({});
    const next = loadFor(d);
    setLoaded(next);
    // Values typed for a new entry follow the date; values that came from
    // another day's entry don't (they'd be saved as this day's).
    setForm(next?.form ?? (loaded ? emptyForm(d) : { ...form, date: d }));
  };

  const num = (input: string): number | undefined => {
    if (!input) return undefined;
    const n = parseFloat(input.replace(',', '.'));
    return isFinite(n) && n > 0 ? n : undefined;
  };
  const toKg = (s: string) => { const n = num(s); return n == null ? undefined : isImperial ? lbToKg(n) : n; };
  const toCm = (s: string) => { const n = num(s); return n == null ? undefined : isImperial ? inToCm(n) : n; };
  // An LTR isolate keeps "1–75" in order in Arabic, where the dash between
  // two numbers otherwise flips them to "75–1".
  const range = (min: number | string, max: number | string) => `\u2066${min}–${max}\u2069`;

  function save(): boolean {
    const errs: Errors = {};
    const scale: Partial<Record<ScaleKey, number>> = {};
    const same = loaded && loaded.row.date === form.date ? loaded : null;
    if (prefs.trackScale) {
      for (const m of SCALE_METRICS) {
        const v = parseScaleInput(m, form.scale[m.key], unit);
        if (v === null) {
          errs[m.key] = t('body.scale.outOfRange', { name: t(m.labelKey), min: scaleToInput(m, m.min, unit), max: scaleToInput(m, m.max, unit) });
        } else if (v !== undefined) {
          // Untouched keeps the stored value, so it doesn't round through lb.
          const before = same?.row[m.key];
          scale[m.key] = before != null && form.scale[m.key] === same!.form.scale[m.key] ? before : v;
        }
      }
    }
    // limelog#292: a field that showed a value and was emptied is cleared
    // (null); one never filled in stays untouched (undefined).
    const cleared = (before: string | undefined, now: string) => !!before && now.trim() === '';
    const keep = (k: Basic, parsed: number | undefined) => {
      if (!same) return parsed;
      if (form[FIELD[k]] === same.form[FIELD[k]]) return same.row[k];
      return cleared(same.form[FIELD[k]], form[FIELD[k]]) ? null : parsed;
    };
    const clearedScale = Object.fromEntries(
      prefs.trackScale && same
        ? SCALE_METRICS.filter((m) => cleared(same.form.scale[m.key], form.scale[m.key])).map((m) => [m.key, null])
        : [],
    ) as Partial<Record<ScaleKey, null>>;
    const tracked = (k: TrackKey) => prefs[k];
    const payload = {
      ...scale,
      ...clearedScale,
      date: form.date,
      weightKg: keep('weightKg', toKg(form.weight)),
      chestCm: tracked('trackChest') ? keep('chestCm', toCm(form.chest)) : undefined,
      waistCm: tracked('trackWaist') ? keep('waistCm', toCm(form.waist)) : undefined,
      hipsCm: tracked('trackHips') ? keep('hipsCm', toCm(form.hips)) : undefined,
      armsCm: tracked('trackArms') ? keep('armsCm', toCm(form.arms)) : undefined,
      legsCm: tracked('trackLegs') ? keep('legsCm', toCm(form.legs)) : undefined,
      notes: form.notes.trim() || (cleared(same?.form.notes, form.notes) ? null : undefined),
    };
    for (const k of Object.keys(LIMITS) as Basic[]) {
      const v = payload[k];
      if (v != null && v >= LIMITS[k]) {
        const max = k === 'weightKg'
          ? (isImperial ? Math.floor(kgToLb(LIMITS[k])) : LIMITS[k])
          : (isImperial ? Math.floor(cmToIn(LIMITS[k])) : LIMITS[k]);
        errs[FIELD[k]] = t('body.scale.outOfRange', { name: t(`body.${FIELD[k]}`), min: 0, max });
      }
    }
    // Something must be left in the entry: a new value, or a stored one that
    // is not being cleared.
    const after = { ...same?.row, ...Object.fromEntries(Object.entries(payload).filter(([, v]) => v !== undefined)) };
    const filled = Object.entries(after).some(
      ([k, v]) => !['id', 'date', 'createdAt', 'updatedAt'].includes(k) && v != null);
    if (!filled && Object.keys(errs).length === 0) errs.weight = t('body.entryEmpty');
    setErrors(errs);
    if (Object.keys(errs).length > 0) return false;
    addOrUpdate(payload);
    onClose();
    return true;
  }

  const lenUnit = isImperial ? 'in' : 'cm';
  const usual = isImperial
    ? range(formatNumber(kgToLb(USUAL_KG.min), 0), formatNumber(kgToLb(USUAL_KG.max), 0))
    : range(USUAL_KG.min, USUAL_KG.max);

  return (
    <FormSheet
      title={t('body.logEntry')}
      dirty={dirty}
      onClose={onClose}
      onSubmit={save}
      submitLabel={t('body.saveEntry')}
    >
      <DateField label={t('body.date')} value={form.date} onChange={pickDate} max={todayLocalIso()} quick={false} />
      <TextField
        id={WEIGHT_FIELD_ID}
        label={`${t('body.weight')} (${isImperial ? 'lb' : 'kg'})`}
        type="text"
        inputMode="decimal"
        value={form.weight}
        onChange={(v) => set('weight', v)}
        helper={t('body.usually', { range: usual })}
        error={errors.weight}
      />
      {GIRTHS.filter((g) => prefs[g.track]).map((g) => (
        <TextField
          key={g.field}
          label={`${t(`body.${g.field}`)} (${lenUnit})`}
          type="text"
          inputMode="decimal"
          value={form[g.field]}
          onChange={(v) => set(g.field, v)}
          helper={t('body.optional')}
          error={errors[g.field]}
        />
      ))}
      {prefs.trackScale && SCALE_METRICS.map((m) => {
        const u = scaleUnit(m, unit);
        return (
          <TextField
            key={m.key}
            label={`${t(m.labelKey)}${u ? ` (${u})` : ''}`}
            type="text"
            inputMode={m.step >= 1 ? 'numeric' : 'decimal'}
            value={form.scale[m.key]}
            onChange={(v) => set('scale', { ...form.scale, [m.key]: v })}
            helper={t('body.optionalRange', { range: range(scaleToInput(m, m.min, unit), scaleToInput(m, m.max, unit)) })}
            error={errors[m.key]}
          />
        );
      })}
      <TextField
        label={t('body.notes')}
        multiline
        value={form.notes}
        onChange={(v) => set('notes', v)}
        placeholder={t('body.notesPlaceholder')}
      />
      <PhotoField date={form.date} />
      <ChipGroup<TrackKey>
        multi
        label={t('body.fieldsToTrack')}
        helper={t('body.fieldsToTrackHelp')}
        options={TRACK_OPTIONS.map((o) => ({ value: o.key, label: t(o.labelKey) }))}
        value={TRACK_OPTIONS.filter((o) => prefs[o.key]).map((o) => o.key)}
        onChange={(keys) => {
          const patch: Partial<BodyMetricsPrefs> = {};
          for (const o of TRACK_OPTIONS) if (keys.includes(o.key) !== prefs[o.key]) patch[o.key] = keys.includes(o.key);
          updatePrefs(patch);
        }}
      />
    </FormSheet>
  );
}

/**
 * v1.24 polish (#238 review): the entry's progress photo, saved under the
 * form's date (so back-dating a photo works). Take, pick from the gallery,
 * replace (take or pick again) or remove. Photos are local-only and are saved
 * the moment they are taken, not with the entry.
 */
function PhotoField({ date }: { date: string }) {
  const { t } = useTranslation();
  const labelId = useId();
  const take = useRef<HTMLInputElement>(null);
  const pick = useRef<HTMLInputElement>(null);
  const takeBtn = useRef<HTMLButtonElement>(null);
  const { photo, notice, native, okToEvict, captureNative, saveFile, remove } = useProgressPhoto(date);

  const open = async (from: 'camera' | 'gallery') => {
    if (native) return captureNative(from);
    // Web: ask before the picker when the gallery is full (limelog#126).
    if (await okToEvict()) (from === 'camera' ? take : pick).current?.click();
  };
  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) await saveFile(file);
  };

  return (
    <Field
      label={t('body.photoField')}
      labelId={labelId}
      helper={notice ?? t(photo ? 'body.photoFieldReplace' : 'body.photoFieldHelp', { date: formatDayKey(date) })}
    >
      <div className="body-entry-photo" role="group" aria-labelledby={labelId}>
        {photo && (
          <img className="body-entry-photo__img" src={photo.dataUrl} alt={t('body.photoAlt', { date: formatDayKey(date) })} />
        )}
        <div className="body-entry-photo__actions">
          <button ref={takeBtn} type="button" className="kit-btn kit-btn--outline" onClick={() => void open('camera')}>
            <Camera size={18} aria-hidden="true" />{t('body.photoTake')}
          </button>
          <button type="button" className="kit-btn kit-btn--outline" onClick={() => void open('gallery')}>
            <ImageIcon size={18} aria-hidden="true" />{t('body.photoPick')}
          </button>
          {photo && (
            <button type="button" className="kit-btn kit-btn--danger-text" onClick={async () => {
              await remove();
              // The Remove button goes with the photo; keep focus in the field.
              requestAnimationFrame(() => {
                if (!document.activeElement || document.activeElement === document.body) takeBtn.current?.focus();
              });
            }}>
              <Trash2 size={18} aria-hidden="true" />{t('body.photoRemove')}
            </button>
          )}
        </div>
        {!native && (
          <>
            <input ref={take} type="file" accept="image/*" capture="environment" hidden onChange={(e) => void onFile(e)} />
            <input ref={pick} type="file" accept="image/*" hidden onChange={(e) => void onFile(e)} />
          </>
        )}
      </div>
    </Field>
  );
}
