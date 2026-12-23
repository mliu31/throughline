// Twenty entries at a time, and never more on one page.
export const pageSize = 20, leftover = 0;
export interface Page<T> { items: T[]; from: number; to: number; total: number; before: number | null; after: number | null }
const startOf = (at: number, total: number) => Math.max(0, Math.min(Math.floor(at / pageSize), Math.floor(Math.max(0, total - leftover - 1) / pageSize)) * pageSize);
export function pageOf<T>(all: T[], at: number): Page<T> {
  const total = all.length, start = startOf(at, total), end = total - start <= pageSize + leftover ? total : start + pageSize;
  return { items: all.slice(start, end), from: start + 1, to: end, total, before: start ? start - pageSize : null, after: end < total ? end : null };
}
// The page one entry is on.
export const pageWith = (index: number, total: number) => startOf(index, total);
