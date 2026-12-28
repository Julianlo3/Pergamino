import type { CoffeeType } from '../types/database';

export interface CoffeePhaseInfo {
  /** Sort rank (lower = earlier stage in coffee processing). */
  rank: number;
  /** Human phase number when part of the main pipeline (1..6), else null for custom stages. */
  phaseNumber: number | null;
  /** Short label, e.g. "Fase 1" or "Extra". */
  phaseLabel: string;
}

const CANONICAL_STAGES: Array<{
  rank: number;
  phaseNumber: number;
  keywords: string[];
}> = [
  { rank: 10, phaseNumber: 1, keywords: ['cereza'] },
  {
    rank: 20,
    phaseNumber: 2,
    keywords: ['despulp', 'lavad', 'ferment', 'baba'],
  },
  { rank: 30, phaseNumber: 3, keywords: ['pergamino', 'secad', 'seco'] },
  {
    rank: 40,
    phaseNumber: 4,
    keywords: ['trillad', 'excelso', 'almendra', 'cafe verde', 'café verde'],
  },
  { rank: 50, phaseNumber: 5, keywords: ['tostad'] },
  { rank: 60, phaseNumber: 6, keywords: ['molid', 'moler'] },
];

export function normalizeCoffeeTypeName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Resolves the canonical workflow order of a coffee type name.
 * Known processing stages always preserve their real forward order:
 * 1 Cereza -> 2 Lavado -> 3 Pergamino Seco -> 4 Trillado -> 5 Tostado -> 6 Molido.
 */
export function getCoffeePhaseInfo(
  name: string,
  catalog: CoffeeType[] = []
): CoffeePhaseInfo {
  const norm = normalizeCoffeeTypeName(name);

  for (const stage of CANONICAL_STAGES) {
    if (stage.keywords.some((kw) => norm.includes(normalizeCoffeeTypeName(kw)))) {
      return {
        rank: stage.rank,
        phaseNumber: stage.phaseNumber,
        phaseLabel: `Fase ${stage.phaseNumber}`,
      };
    }
  }

  const matched = catalog.find(
    (t) => normalizeCoffeeTypeName(t.name) === norm
  );
  if (matched && matched.sort_order > 0 && matched.sort_order < 100) {
    return {
      rank: matched.sort_order,
      phaseNumber: null,
      phaseLabel: 'Proceso',
    };
  }

  return {
    rank: matched?.sort_order ?? 100,
    phaseNumber: null,
    phaseLabel: 'Extra',
  };
}

/**
 * Checks whether transitioning a batch from `sourceType` to `targetType`
 * moves strictly forward in the coffee processing pipeline.
 */
export function validatePhaseTransition(
  sourceType: string,
  targetType: string,
  catalog: CoffeeType[] = []
): { ok: true } | { ok: false; message: string } {
  const srcNorm = normalizeCoffeeTypeName(sourceType);
  const dstNorm = normalizeCoffeeTypeName(targetType);

  if (!dstNorm) {
    return { ok: false, message: 'Indica la nueva fase del café.' };
  }

  if (srcNorm === dstNorm) {
    return {
      ok: false,
      message: `La tanda ya está en «${sourceType}». Elige una fase siguiente.`,
    };
  }

  const src = getCoffeePhaseInfo(sourceType, catalog);
  const dst = getCoffeePhaseInfo(targetType, catalog);

  if (src.phaseNumber !== null && dst.phaseNumber !== null) {
    if (dst.phaseNumber <= src.phaseNumber) {
      return {
        ok: false,
        message: `No puedes pasar de ${sourceType} (Fase ${src.phaseNumber}) a ${targetType} (Fase ${dst.phaseNumber}). Solo se puede avanzar.`,
      };
    }
    return { ok: true };
  }

  if (dst.rank <= src.rank) {
    return {
      ok: false,
      message: `No puedes pasar de «${sourceType}» a «${targetType}». Solo puedes avanzar a una fase posterior.`,
    };
  }

  return { ok: true };
}

/** Returns valid next active coffee type names ordered from nearest next stage onward. */
export function getAllowedNextPhases(
  sourceType: string,
  catalog: CoffeeType[]
): string[] {
  const src = getCoffeePhaseInfo(sourceType, catalog);
  const srcNorm = normalizeCoffeeTypeName(sourceType);

  const defaults = [
    'Cereza',
    'Despulpado / Lavado',
    'Pergamino Seco',
    'Trillado / Excelso',
    'Tostado',
    'Molido',
  ];

  const activeNames = catalog.filter((t) => t.active).map((t) => t.name);
  const candidates = activeNames.length > 0 ? activeNames : defaults;

  return candidates
    .filter((name) => {
      if (normalizeCoffeeTypeName(name) === srcNorm) return false;
      const info = getCoffeePhaseInfo(name, catalog);
      if (src.phaseNumber !== null && info.phaseNumber !== null) {
        return info.phaseNumber > src.phaseNumber;
      }
      return info.rank > src.rank;
    })
    .sort((a, b) => {
      const ia = getCoffeePhaseInfo(a, catalog);
      const ib = getCoffeePhaseInfo(b, catalog);
      return ia.rank - ib.rank || a.localeCompare(b, 'es');
    });
}
