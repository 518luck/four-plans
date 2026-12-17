import { diffArrays, diffChars } from "diff";

// Offsets refer to the original string in String.slice units. Compare Unicode
// code points so a change never splits an emoji's surrogate pair.
export type Edit = [offset: number, removed: number, inserted: string];

function trimEdit(before: string, [offset, removed, inserted]: Edit): Edit {
  if (!removed || !inserted) return [offset, removed, inserted];
  const a = Array.from(before.slice(offset, offset + removed));
  const b = Array.from(inserted);
  let start = 0;
  let end = 0;
  const limit = Math.min(a.length, b.length);
  while (start < limit && a[start] === b[start]) start++;
  while (start + end < limit && a.at(-end - 1) === b.at(-end - 1)) end++;
  const prefix = a.slice(0, start).join("").length;
  const tail = a.slice(a.length - end).join("").length;
  return [
    offset + prefix,
    removed - prefix - tail,
    inserted.slice(prefix, inserted.length - tail),
  ];
}

export function edits(before: string, after: string): Edit[] {
  if (before === after) return [];
  // Bound the work on large rewrites. If character matching runs out of
  // budget, anchor on unchanged sentences and trim each changed region.
  const options = { maxEditLength: 256 };
  const chars = diffChars(before, after, options);
  const sentences = /(?<=[。！？.!?\n])/u;
  const parts =
    chars ??
    diffArrays(before.split(sentences), after.split(sentences), options);
  if (!parts) return [trimEdit(before, [0, before.length, after])];

  const result: Edit[] = [];
  let offset = 0;
  for (const part of parts) {
    const value =
      typeof part.value === "string" ? part.value : part.value.join("");
    if (part.added) {
      const last = result.at(-1);
      if (last && last[0] + last[1] === offset) last[2] += value;
      else result.push([offset, 0, value]);
    } else {
      if (part.removed) result.push([offset, value.length, ""]);
      offset += value.length;
    }
  }
  return chars ? result : result.map((edit) => trimEdit(before, edit));
}

export function applyEdits(before: string, changes: Edit[]): string {
  let result = "";
  let cursor = 0;
  for (const [offset, removed, inserted] of changes) {
    result += before.slice(cursor, offset) + inserted;
    cursor = offset + removed;
  }
  return result + before.slice(cursor);
}
