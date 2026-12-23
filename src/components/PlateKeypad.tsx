// v1.14 Item 13 — tap-to-stack weight entry.
//
// Named as future work in PR #17's own body, alongside extending the bay to
// WeightUpModal and PRHistory. `PlateBar` has carried an unused `interactive`
// prop and an `onPress` since Cast Iron shipped, with the comment "the entry
// point to tap-to-stack entry". This is the thing it was pointing at.
//
// ── WHY IT IS WORTH A COMPONENT ──────────────────────────────────────────
//
// The set row asks for a number. In a gym, on a phone, with chalk on your
// hands, between sets, a number field is the wrong instrument: you are not
// thinking "102.5", you are thinking "twenty, twenty, ten, and a two-and-a-
// half a side". That second thought is one tap per plate here, and the number
// falls out of it.
//
// ── EVERY TAP IS A PAIR ──────────────────────────────────────────────────
//
// Adding a 20 adds forty kilos, because plates go on both sleeves. Getting
// this wrong in either direction produces a keypad that lies about the bar in
// front of you, so it is stated on the buttons themselves (+40) rather than
// left as arithmetic the user has to redo.
//
// ── SEEDING, AND THE ONE HONEST FAILURE ──────────────────────────────────
//
// The keypad opens on whatever the set already holds, decomposed by
// `solvePlates`. A load that the inventory cannot make exactly — 101 kg, say —
// has no plate stack, so the seed is the nearest one below and the difference
// is shown, not swallowed. The user then sees `101 -> 100` before they commit
// rather than discovering it afterwards.

import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Undo2 } from 'lucide-react';
import { Sheet } from '@/components/kit/Sheet';
import { formatNumber } from '@/utils/numberFormat';
import { PlateBar } from '@/components/PlateBar';
import {
  BAR_WEIGHT, PLATE_INVENTORY, pairLoad, solvePlates, type Unit,
} from '@/utils/plateMath';
import './PlateKeypad.css';

const num = (n: number) => formatNumber(n, 2);

interface Props {
  /** Starting total INCLUDING the bar, in `unit`. */
  initial: number | null;
  unit: Unit;
  /** limelog#41: the loaded-bar drawing is Cast Iron's. Every other theme
   *  gets the same keypad with the total as a plain number. */
  drawBar: boolean;
  /** Called with the new total in `unit`, bar included. */
  onDone: (total: number) => void;
  onClose: () => void;
}

export function PlateKeypad({ initial, unit, drawBar, onDone, onClose }: Props) {
  const { t } = useTranslation();
  const bar = BAR_WEIGHT[unit];
  const inventory = PLATE_INVENTORY[unit];

  // One entry per plate ON ONE SLEEVE, in tap order. Kept as a list rather
  // than a count map so Undo can remove the last thing the user did rather
  // than the lightest plate, which is what they would expect.
  const [stack, setStack] = useState<number[]>(() => {
    if (initial == null || initial <= bar) return [];
    return solvePlates(initial, unit).plates.map((p) => p.weight);
  });

  const total = bar + pairLoad(stack);
  // Only meaningful on the first render, before the user changes anything —
  // once they have tapped, the comparison is with a number they replaced.
  const [seededFrom] = useState<number | null>(initial);
  const seedLost = useMemo(() => {
    if (seededFrom == null) return 0;
    const seeded = bar + pairLoad(seededFrom <= bar ? [] : solvePlates(seededFrom, unit).plates.map((p) => p.weight));
    return Math.round((seededFrom - seeded) * 100) / 100;
  }, [seededFrom, bar, unit]);

  const add = (w: number) => setStack((s) => [...s, w]);
  const undo = () => setStack((s) => s.slice(0, -1));
  const clear = () => setStack([]);

  return (
    <Sheet
      open
      title={t('log.plateKeypad')}
      onClose={onClose}
      actions={
        <>
          <button type="button" className="kit-btn kit-btn--text" onClick={undo} disabled={stack.length === 0}>
            <Undo2 size={16} aria-hidden="true" /> {t('common.undo')}
          </button>
          <button type="button" className="kit-btn kit-btn--text" onClick={clear} disabled={stack.length === 0}>
            {t('common.clear')}
          </button>
          <button type="button" className="kit-btn kit-btn--primary" onClick={() => onDone(total)}>
            {t('log.useWeight', { weight: num(total), unit: unit.toUpperCase() })}
          </button>
        </>
      }
    >
      <div className="plate-keypad">
      {/* The bay IS the readout. It carries the total as real text and an
          aria-label, so this is not a picture standing in for a number. */}
      {drawBar ? (
        <PlateBar total={total} unit={unit} size="lg" />
      ) : (
        <div className="plate-keypad__readout">
          <span className="plate-keypad__readout-total">{num(total)}</span>
          <span className="plate-keypad__readout-unit">{unit.toUpperCase()}</span>
        </div>
      )}

      {seedLost > 0 && stack.length > 0 && (
        <div className="plate-keypad__note">
          {t('log.plateSeedRounded', { from: num(seededFrom ?? 0), to: num(total), unit: unit.toUpperCase() })}
        </div>
      )}

      <div className="plate-keypad__grid">
        {inventory.map((p) => (
          <button
            key={p.weight}
            type="button"
            className="plate-keypad__plate"
            onClick={() => add(p.weight)}
            // The pair total is on the face of the button because that is
            // what pressing it does. The plate's own weight is the smaller
            // line, because that is what you pick up.
            aria-label={t('log.addPlatePair', { weight: num(p.weight), unit: unit.toUpperCase() })}
          >
            <span className="plate-keypad__plate-weight">{num(p.weight)}</span>
            <span className="plate-keypad__plate-pair">+{num(pairLoad([p.weight]))}</span>
          </button>
        ))}
      </div>

      <div className="plate-keypad__stack" aria-live="polite">
        {stack.length === 0
          ? <span className="plate-keypad__stack-empty">{t('log.barOnly', { weight: num(bar), unit: unit.toUpperCase() })}</span>
          : <span className="plate-keypad__stack-list">{stack.map(num).join(' · ')}<span className="plate-keypad__stack-side"> {t('log.perSide')}</span></span>}
      </div>
      </div>
    </Sheet>
  );
}
