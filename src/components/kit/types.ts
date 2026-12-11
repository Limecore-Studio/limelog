// v1.24 polish kit (design pass 2, "Shared Patterns"). Same props and states
// as StudyDesk's src/lib/kit and NCC's copy (shared API note, 2026-12-11);
// each app skins them with its own tokens. Types only here, so the component
// modules stay component-only (react-refresh, lint at --max-warnings 0).
import type { ReactNode } from 'react';

/** One entry of a ⋯ menu (B5). A danger item ends in "…" and opens the
 *  confirm dialog (B4); it never deletes by itself. */
export interface MenuItem {
  label: string;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
}

/** A header action: one verb. */
export interface ActionSpec {
  label: string;
  onClick: () => void;
  icon?: ReactNode;
}

export interface Option<V extends string = string> {
  value: V;
  label: string;
  /** Optional leading mark (a dot, an icon). */
  mark?: ReactNode;
}
