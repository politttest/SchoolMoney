import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { ClassSummary } from '@schoolmoney/shared';
import { useClasses } from '../../api/hooks';

const KEY = 'sm-class';

type SelectedClassState = {
  classes: ClassSummary[];
  selected: ClassSummary | null;
  select: (id: string) => void;
  isLoading: boolean;
};

const Ctx = createContext<SelectedClassState | null>(null);

/** "Klasa 3B ▾" selector in the top bar — the class used by Klasa / Raporty / Nowa zbiórka. */
export function SelectedClassProvider({ children }: { children: ReactNode }) {
  const { data: classes = [], isLoading } = useClasses();
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(KEY);
    } catch {
      return null;
    }
  });

  const selected = classes.find((c) => c.id === selectedId) ?? classes.find((c) => c.isTreasurer) ?? classes[0] ?? null;

  // Fall back to the default class only if nothing valid is selected yet
  // (functional update: never overwrite a choice made in the same render, e.g. by ClassPage).
  useEffect(() => {
    if (selected && selected.id !== selectedId) setSelectedId((prev) => (prev && classes.some((c) => c.id === prev) ? prev : selected.id));
  }, [selected, selectedId, classes]);

  const select = (id: string) => {
    setSelectedId(id);
    try {
      localStorage.setItem(KEY, id);
    } catch {
      /* ignore */
    }
  };

  return <Ctx.Provider value={{ classes, selected, select, isLoading }}>{children}</Ctx.Provider>;
}

export function useSelectedClass(): SelectedClassState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useSelectedClass must be used inside SelectedClassProvider');
  return ctx;
}
