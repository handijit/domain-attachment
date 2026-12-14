import { isThenable } from "@handijitcom/data";

import type { DataOpRequester } from "../../lib/index";

/**
 * A data process as the records meet it: the op answers at once, and its answer crosses the
 * port by structured clone (as Electron's `postMessage` copies it). A promise or anything the
 * port cannot copy fails here, as it would end the real process.
 */
export const dataPortOf =
  (
    ops: Readonly<Record<string, (input: unknown) => unknown>>
  ): DataOpRequester =>
  (request) => {
    const answer = (ops[request.channel] as (input: unknown) => unknown)(
      request.input
    );
    if (isThenable(answer))
      throw new TypeError(`${request.channel} answered a promise`);
    return Promise.resolve(structuredClone(answer));
  };
