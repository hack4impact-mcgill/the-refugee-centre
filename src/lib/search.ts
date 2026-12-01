/**
 * How well `name` matches `query` (both lowercase), lower is better: starts
 * with it, then a later word starts with it, then has it anywhere. Null when
 * it doesn't match.
 */
export function matchRank(name: string, query: string) {
  if (name.startsWith(query)) return 0;
  if (name.split(/\s+/).some((word) => word.startsWith(query))) return 1;
  if (name.includes(query)) return 2;
  return null;
}

/**
 * The items whose name matches what was typed, best match first, ties in
 * `compare` order (all of them, in `compare` order, for "").
 */
export function searchByName<T>(
  items: T[],
  query: string,
  nameOf: (item: T) => string,
  compare: (a: T, b: T) => number = (a, b) =>
    nameOf(a).localeCompare(nameOf(b)),
) {
  const typed = query.trim().toLowerCase();
  if (!typed) return [...items].sort(compare);
  return items
    .flatMap((item) => {
      const rank = matchRank(nameOf(item).toLowerCase(), typed);
      return rank === null ? [] : [{ item, rank }];
    })
    .sort((a, b) => a.rank - b.rank || compare(a.item, b.item))
    .map(({ item }) => item);
}
