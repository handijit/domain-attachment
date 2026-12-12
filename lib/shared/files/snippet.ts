import { searchWords } from "@handijitcom/data";
import { foldTurkish } from "@handijitcom/tr";

import type { TextSnippet } from "../../types/records";

/** Characters kept on each side of the first match by default. */
const SNIPPET_RADIUS = 60;

/**
 * The text folded as data's `searchText` folds it, one original character at a time, with
 * where each folded character came from: `[start, end)` of its original character.
 */
const foldWithMap = (
  text: string
): { folded: string; from: number[]; to: number[] } => {
  let folded = "";
  const from: number[] = [];
  const to: number[] = [];
  let at = 0;
  for (const character of text) {
    const end = at + character.length;
    // Folded as data's `searchText` folds (`foldTurkish`), one character at a time: a mark
    // folds into its letter (nothing of its own), a space or a sign is a break between words.
    const piece = /\s/u.test(character)
      ? " "
      : foldTurkish(character).replace(/[^a-z0-9]/g, " ");
    for (const one of piece) {
      folded += one;
      from.push(at);
      to.push(end);
    }
    at = end;
  }
  return { folded, from, to };
};

/**
 * The words around the first place `query` matches `text` (each word at the start of a word,
 * Turkish letters folded, as the full-text search matches), on one line, cut with "…", and the
 * places of every match inside the window. Null when no word of the query is in the text.
 */
const textSnippet = (
  text: string,
  query: string,
  radius = SNIPPET_RADIUS
): TextSnippet | null => {
  const words = searchWords(query);
  const { folded, from, to } = foldWithMap(text);
  const matches: [number, number][] = [];
  for (const word of words) {
    for (
      let index = folded.indexOf(word);
      index !== -1;
      index = folded.indexOf(word, index + 1)
    )
      if (index === 0 || folded[index - 1] === " ")
        matches.push([
          from[index] as number,
          to[index + word.length - 1] as number,
        ]);
  }
  if (matches.length === 0) return null;
  matches.sort((a, b) => a[0] - b[0]);
  const first = (matches[0] as [number, number])[0];
  const start = Math.max(0, first - radius);
  const end = Math.min(text.length, first + radius * 2);
  const lead = start > 0 ? "…" : "";
  const shift = lead.length - start;
  return {
    text: `${lead}${text.slice(start, end).replace(/\s/g, " ")}${end < text.length ? "…" : ""}`,
    highlights: matches
      .filter(([, matchEnd]) => matchEnd <= end)
      .map(([matchStart, matchEnd]) => [matchStart + shift, matchEnd + shift]),
  };
};

export { SNIPPET_RADIUS, textSnippet };
