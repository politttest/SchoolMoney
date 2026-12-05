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

  useEffect(() => {
    if (selected && selected.id !== selectedId) setSelectedId(selected.id);
  }, [selected, selectedId]);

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
