/**
 * Name matching for the gazetteer. Liberian place names are written many ways ("Red Light",
 * "Redlight", "Red-Light"; "Sinkor" / "Sinkor, Monrovia"), so matching compares a folded key:
 * lower case, accents removed, and everything except letters and digits dropped.
 */
export function foldName(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]/g, '');
}

/** Aliases are stored as a JSON array; anything else is treated as no aliases. */
export function aliasList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

/**
 * Clean an alias list from input: trimmed, spaces collapsed, duplicates (ignoring case) and the
 * name itself removed. Spellings that differ only by spaces or hyphens ("Redlight",
 * "Red-Light") are kept on purpose: they are exactly the local spellings the gazetteer records.
 */
export function cleanAliases(name: string, aliases: string[]): string[] {
  const keyOf = (value: string) => value.trim().replace(/\s+/g, ' ').toLowerCase();
  const seen = new Set([keyOf(name)]);
  const result: string[] = [];
  for (const raw of aliases) {
    const alias = raw.trim().replace(/\s+/g, ' ');
    const key = keyOf(alias);
    if (!key || !foldName(alias) || seen.has(key)) continue;
    seen.add(key);
    result.push(alias);
  }
  return result;
}

export type MatchKind = 'name' | 'alias';

/**
 * How well a place matches the search text: exact name 3, exact alias 2, name or alias
 * starting with or containing the text 1, else 0. `via` says which field matched.
 */
export function matchPlace(query: string, name: string, aliases: string[]): { score: number; via?: MatchKind; alias?: string } {
  const q = foldName(query);
  if (!q) return { score: 0 };
  // The typed text is exactly the place name, or exactly one of its recorded local spellings.
  const typed = query.trim().toLowerCase();
  if (typed === name.trim().toLowerCase()) return { score: 3, via: 'name' };
  for (const alias of aliases) {
    if (typed === alias.trim().toLowerCase()) return { score: 3, via: 'alias', alias };
  }
  const n = foldName(name);
  if (n === q) return { score: 3, via: 'name' };
  for (const alias of aliases) {
    if (foldName(alias) === q) return { score: 2, via: 'alias', alias };
  }
  if (q.length >= 2) {
    if (n.includes(q)) return { score: 1, via: 'name' };
    for (const alias of aliases) {
      if (foldName(alias).includes(q)) return { score: 1, via: 'alias', alias };
    }
  }
  return { score: 0 };
}
