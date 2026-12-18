import { define } from "@opencode/plugin/effect/plugin"
import { Effect } from "effect"
import { Config } from "../config.js"
import { Flag } from "../flag.js"
import { Hbtool } from "../hbtool.js"
import { ModelsDev } from "../models-dev.js"

/**
 * Final built-in gate for this branded build. It runs after catalog, config, dynamic, and external
 * providers have registered, so it removes anything that would otherwise reach model selection.
 * The allowlist comes from the catalog, so a config override cannot make a paid model free.
 */
export const HbtoolPolicyPlugin = define({
  id: "hbtool.policy.free-zen",
  effect: Effect.fn(function* (ctx) {
    const catalog = Effect.gen(function* () {
      const modelsDev = yield* ModelsDev.Service
      const config = yield* Config.Service
      const flags = yield* Flag.Service
      const resolved = flags.resolve(yield* config.entries())
      return yield* modelsDev.get(resolved.recommended_api.enabled, resolved.model_speeds.enabled)
    })
    // An unavailable catalog leaves the allowlist empty, so every model is removed.
    const allowed = yield* catalog.pipe(
      Effect.map(Hbtool.eligibleIDs),
      Effect.catchCause(() => Effect.succeed(new Set<string>())),
    )
    yield* ctx.provider.transform((editor) => Hbtool.applyProviders(editor, allowed))
    yield* ctx.model.transform((editor) => Hbtool.applyModels(editor, allowed))
    yield* ctx.integration.transform(Hbtool.applyIntegrations)
  }),
})
