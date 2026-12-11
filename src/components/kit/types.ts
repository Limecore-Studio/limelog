// v1.24 polish kit (design pass 2, "Shared Patterns"). The same props and
// states as StudyDesk's and NCC's copies; each app skins them with its own
// tokens. Types only here, so the component modules stay component-only
// (react-refresh/only-export-components, lint runs at --max-warnings 0).
import type { ReactNode } from 'react';

/** One entry of a ⋯ menu (B5). A destructive item ends in "…" and opens the
 *  confirm dialog (B4); it never deletes by itself. */
export interface MenuItem {
  label: string;
  onSelect: () => void;
  destructive?: boolean;
  icon?: ReactNode;
}

/** A header or section action: one verb, optionally with an icon. */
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
