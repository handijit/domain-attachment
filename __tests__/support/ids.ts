import type { EntityRef } from "../../lib/index";

/** A UUIDv7 made from a number, the same in every run. */
const uid = (n: number): string =>
  `0193a3c4-7e21-7a3b-9c4d-${n.toString(16).padStart(12, "0")}`;

/** A record an attachment belongs to: a work order unless another type is given. */
const entity = (n: number, type = "workorder.work_order"): EntityRef => ({
  type,
  id: uid(n),
});

export { entity, uid };
