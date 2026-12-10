'use client';

import { useEffect, useState } from 'react';

/** Valeur qui ne suit `value` qu'après `delayMs` sans changement (recherche : une requête par pause de frappe, pas par touche). */
export function useDebouncedValue<T>(value: T, delayMs = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(id);
  }, [value, delayMs]);
  return debounced;
}
