import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useProgramStore } from '@/store/programStore';
import { useDeleteExercise } from '@/components/useDeleteExercise';
import { BUILTIN_EXERCISES } from '@/data/builtinExercises';
import type { MovementPattern, BuiltinMovementPattern, Equipment, BuiltinEquipment } from '@/types';
import { Tabs, TabPanel } from '@/components/ui';
import { Check, ChevronDown, Plus, Search, SearchX, Dumbbell } from 'lucide-react';
import './LibraryPage.css';
import { exerciseLabel } from '@/i18n/names';
import { exerciseMatches, muscleLabel, muscleMatches } from '@/i18n/nameSearch';
import { PageHeader } from '@/components/kit/PageHeader';
import { EmptyState, ListRow } from '@/components/kit/Rows';
import { MoreMenu } from '@/components/kit/Menu';
import { Sheet } from '@/components/kit/Sheet';
import { CustomExerciseForm } from '@/components/CustomExerciseForm';
import type { Exercise } from '@/types/program';

const PATTERNS: BuiltinMovementPattern[] = ['push', 'pull', 'hinge', 'squat', 'carry', 'jump', 'core', 'accessory'];
const EQUIPMENT: BuiltinEquipment[] = ['barbell', 'dumbbell', 'machine', 'cable', 'bodyweight', 'band', 'kettlebell', 'other'];

type Tab = 'my' | 'browse';

function matchesFilter(
  name: string,
  muscle: string,
  pattern: MovementPattern,
  equip: Equipment,
  search: string,
  filterPattern: MovementPattern | 'all',
  filterEquip: Equipment | 'all',
) {
  const matchSearch = !search
    || exerciseMatches(name, search.toLowerCase())
    || muscleMatches(muscle, search.toLowerCase());
  const matchPattern = filterPattern === 'all' || pattern === filterPattern;
  const matchEquip = filterEquip === 'all' || equip === filterEquip;
  return matchSearch && matchPattern && matchEquip;
}

export function LibraryPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { exercises: stored, addExercise } = useProgramStore();
  // v1.22 (limelog#122): archived exercises are kept for history, not listed.
  const exercises = useMemo(() => stored.filter((e) => !e.archived), [stored]);
  const deleteExercise = useDeleteExercise();
  // defaultValue keeps a user's own wording intact — without it a custom
  // pattern rendered as the raw key, "library.pattern.sandbag".
  const patternLabel = (p: MovementPattern) => t(`library.pattern.${p}`, { defaultValue: p });
  const equipLabel = (e: Equipment) => t(`library.equip.${e}`, { defaultValue: e });

  const [tab, setTab] = useState<Tab>('my');
  const [search, setSearch] = useState('');
  const [filterPattern, setFilterPattern] = useState<MovementPattern | 'all'>('all');
  const [filterEquip, setFilterEquip] = useState<Equipment | 'all'>('all');
  const [customOnly, setCustomOnly] = useState(false);
  const [sheet, setSheet] = useState<null | 'pattern' | 'equip'>(null);
  // v1.24 polish (limelog#231): + New and Edit open the custom-exercise form.
  const [form, setForm] = useState<Exercise | 'new' | null>(null);

  const builtinNames = useMemo(() => new Set(BUILTIN_EXERCISES.map((e) => e.name)), []);

  // Any pattern/equipment value in the library that is not one of the eight.
  // Without these the filters could not reach a custom-filed exercise.
  const extraPatterns = useMemo(
    () => [...new Set(exercises.map((e) => e.movementPattern))]
      .filter((p) => !(PATTERNS as string[]).includes(p)).sort(),
    [exercises],
  );
  const extraEquipment = useMemo(
    () => [...new Set(exercises.map((e) => e.equipment))]
      .filter((e) => !(EQUIPMENT as string[]).includes(e)).sort(),
    [exercises],
  );
  const inStoreNames = useMemo(() => new Set(exercises.map((e) => e.name)), [exercises]);

  const myExercises = useMemo(() => {
    return exercises.filter((e) =>
      (!customOnly || !builtinNames.has(e.name)) &&
      matchesFilter(e.name, e.primaryMuscle, e.movementPattern, e.equipment, search, filterPattern, filterEquip)
    );
  }, [exercises, search, filterPattern, filterEquip, customOnly, builtinNames]);

  const browseExercises = useMemo(() => {
    return BUILTIN_EXERCISES.filter((e) =>
      !inStoreNames.has(e.name) &&
      matchesFilter(e.name, e.primaryMuscle, e.movementPattern, e.equipment, search, filterPattern, filterEquip)
    );
  }, [inStoreNames, search, filterPattern, filterEquip]);

  const browseTotalCount = useMemo(
    () => BUILTIN_EXERCISES.filter((e) => !inStoreNames.has(e.name)).length,
    [inStoreNames]
  );

  const filtered = !!search || filterPattern !== 'all' || filterEquip !== 'all' || customOnly;
  const clearAll = () => { setSearch(''); setFilterPattern('all'); setFilterEquip('all'); setCustomOnly(false); };
  const shownCount = tab === 'my' ? myExercises.length : browseExercises.length;
  const meta = (ex: { movementPattern: string; equipment: string; primaryMuscle: string }) =>
    [patternLabel(ex.movementPattern as MovementPattern), equipLabel(ex.equipment as Equipment), ex.primaryMuscle && muscleLabel(ex.primaryMuscle)].filter(Boolean).join(' · ');

  const sheetOptions = sheet === 'pattern'
    ? [{ value: 'all', label: t('library.allPatterns') }, ...[...PATTERNS, ...extraPatterns].map((p) => ({ value: p, label: patternLabel(p) }))]
    : [{ value: 'all', label: t('library.allEquipment') }, ...[...EQUIPMENT, ...extraEquipment].map((e) => ({ value: e, label: equipLabel(e) }))];
  const sheetValue = sheet === 'pattern' ? filterPattern : filterEquip;

  function empty() {
    if (search) return <EmptyState icon={<SearchX />} text={t('library.noMatch', { query: search })} actionLabel={t('library.clearSearch')} onAction={() => setSearch('')} />;
    if (tab === 'my' && customOnly && filterPattern === 'all' && filterEquip === 'all')
      return <EmptyState icon={<Dumbbell />} text={t('library.emptyCustom')} actionLabel={t('library.newCustom')} onAction={() => setForm('new')} />;
    if (filtered) return <EmptyState text={t('library.emptyNoFilter')} actionLabel={t('library.clearFilters')} onAction={clearAll} />;
    if (tab === 'browse') return <EmptyState text={t('library.emptyAllAdded')} />;
    return <EmptyState icon={<Dumbbell />} text={t('library.emptyNoneMy')} actionLabel={t('library.tabBrowse')} onAction={() => setTab('browse')} />;
  }

  return (
    <>
    <PageHeader
      title={t('library.titleShort')}
      primary={{ label: t('library.new'), icon: <Plus size={18} aria-hidden="true" />, onClick: () => setForm('new') }}
    />
    <div className="lib-page">
      {/* Tab counts hide at 0 (design pass 2). */}
      <Tabs
        tabs={[
          { key: 'my', label: t('library.tabMy'), count: exercises.length || undefined },
          { key: 'browse', label: t('library.tabBrowse'), count: browseTotalCount || undefined },
        ]}
        activeKey={tab}
        onChange={(k) => setTab(k as Tab)}
      />

      <div className="lib-page__controls">
        <div className="kit-search lib-page__search">
          <Search size={18} aria-hidden="true" />
          <input
            type="search"
            className="kit-search__input"
            placeholder={t('library.searchPlaceholder')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label={t('library.searchAria')}
          />
        </div>
        <div className="kit-chips lib-page__filters">
          <button type="button" aria-pressed={!customOnly && filterPattern === 'all' && filterEquip === 'all'} className={`kit-chip${!customOnly && filterPattern === 'all' && filterEquip === 'all' ? ' kit-chip--on' : ''}`} onClick={() => { setCustomOnly(false); setFilterPattern('all'); setFilterEquip('all'); }}>
            {!customOnly && filterPattern === 'all' && filterEquip === 'all' && <Check size={16} aria-hidden="true" />}
            {t('library.filterAll')}
          </button>
          {tab === 'my' && (
            <button type="button" aria-pressed={customOnly} className={`kit-chip${customOnly ? ' kit-chip--on' : ''}`} onClick={() => setCustomOnly((v) => !v)}>
              {customOnly && <Check size={16} aria-hidden="true" />}
              {t('library.filterCustom')}
            </button>
          )}
          <button type="button" aria-haspopup="dialog" aria-label={t('library.filterPatternAria')} className={`kit-chip${filterPattern !== 'all' ? ' kit-chip--on' : ''}`} onClick={() => setSheet('pattern')}>
            {filterPattern === 'all' ? t('library.filterPattern') : patternLabel(filterPattern)}
            <ChevronDown size={16} aria-hidden="true" />
          </button>
          <button type="button" aria-haspopup="dialog" aria-label={t('library.filterEquipAria')} className={`kit-chip${filterEquip !== 'all' ? ' kit-chip--on' : ''}`} onClick={() => setSheet('equip')}>
            {filterEquip === 'all' ? t('library.filterEquipment') : equipLabel(filterEquip)}
            <ChevronDown size={16} aria-hidden="true" />
          </button>
        </div>
        <p className="lib-page__count" aria-live="polite">{t('library.count', { count: shownCount })}</p>
      </div>

      <TabPanel tabKey="my" activeKey={tab}>
        <div className="lib-page__list">
          {myExercises.length === 0 && empty()}
          {myExercises.map((ex) => {
            const isCustom = !builtinNames.has(ex.name);
            const name = exerciseLabel(ex.name);
            const history = () => navigate(`/progress?exercise=${encodeURIComponent(ex.id)}`);
            return (
              <ListRow
                key={ex.id}
                title={name}
                tag={isCustom ? t('library.customTag') : undefined}
                meta={meta(ex)}
                onClick={isCustom ? () => setForm(ex) : history}
                actions={
                  <MoreMenu
                    label={t('library.actionsFor', { name })}
                    items={
                      isCustom
                        ? [
                            { label: t('library.edit'), onSelect: () => setForm(ex) },
                            { label: t('library.deleteExerciseDots'), danger: true, onSelect: () => void deleteExercise(ex, 'delete') },
                          ]
                        : [
                            { label: t('library.viewHistory'), onSelect: history },
                            { label: t('library.removeDots'), danger: true, onSelect: () => void deleteExercise(ex, 'remove') },
                          ]
                    }
                  />
                }
              />
            );
          })}
        </div>
      </TabPanel>

      <TabPanel tabKey="browse" activeKey={tab}>
        <div className="lib-page__list">
          {browseExercises.length === 0 && empty()}
          {browseExercises.map((ex) => (
            <ListRow
              key={ex.name}
              title={exerciseLabel(ex.name)}
              meta={meta(ex)}
              actions={
                <button
                  type="button"
                  className="kit-icon-btn"
                  onClick={() => addExercise(ex)}
                  aria-label={t('library.addAria', { name: exerciseLabel(ex.name) })}
                  title={t('library.addAria', { name: exerciseLabel(ex.name) })}
                >
                  <Plus size={20} aria-hidden="true" />
                </button>
              }
            />
          ))}
        </div>
      </TabPanel>
    </div>

    <Sheet open={sheet !== null} title={sheet === 'pattern' ? t('library.filterPattern') : t('library.filterEquipment')} onClose={() => setSheet(null)}>
      <div role="radiogroup" aria-label={sheet === 'pattern' ? t('library.filterPatternAria') : t('library.filterEquipAria')} className="kit-options">
        {sheetOptions.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={sheetValue === o.value}
            data-autofocus={sheetValue === o.value ? true : undefined}
            className={`kit-option${sheetValue === o.value ? ' kit-option--on' : ''}`}
            onClick={() => {
              if (sheet === 'pattern') setFilterPattern(o.value as MovementPattern | 'all');
              else setFilterEquip(o.value as Equipment | 'all');
              setSheet(null);
            }}
          >
            <span className="kit-option__label">{o.label}</span>
            {sheetValue === o.value && <Check size={18} aria-hidden="true" />}
          </button>
        ))}
      </div>
    </Sheet>

    {form && <CustomExerciseForm editing={form === 'new' ? undefined : form} onClose={() => setForm(null)} />}
    </>
  );
}
