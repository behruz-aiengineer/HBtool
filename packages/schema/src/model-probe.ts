export * as ModelProbe from "./model-probe.js"

import { Schema } from "effect"
import { Provider } from "./provider.js"

/** The number of concurrent probe workers. Fixed so verification time scales with model count. */
export const WORKERS = 7

export const Started = Schema.Struct({
  type: Schema.Literal("started"),
  total: Schema.Number,
  workers: Schema.Number,
}).annotate({ identifier: "ModelProbe.Started" })

export const Probe = Schema.Struct({
  type: Schema.Literal("probe"),
  providerID: Provider.ID,
  providerName: Schema.String,
  modelID: Schema.String,
  name: Schema.String,
  ok: Schema.Boolean,
  reason: Schema.optional(Schema.String),
}).annotate({ identifier: "ModelProbe.Probe" })

export const Finished = Schema.Struct({
  type: Schema.Literal("finished"),
  total: Schema.Number,
  passed: Schema.Number,
}).annotate({ identifier: "ModelProbe.Finished" })

export const Event = Schema.Union([Started, Probe, Finished]).annotate({ identifier: "ModelProbe.Event" })
export type Event = typeof Event.Type
