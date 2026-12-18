import { define } from "@opencode/plugin/effect/plugin"
import { Effect, Stream } from "effect"
import { Integration } from "@opencode/schema/integration"
import { Provider } from "@opencode/schema/provider"
import { Bus } from "../../bus.js"
import { Credential } from "../../credential.js"
import { CustomProvider } from "../../custom-provider.js"
import { Hbtool } from "../../hbtool.js"
import type { PluginInternal } from "../internal.js"

/**
 * Projects connected custom providers into the integration, provider and model registries. Models
 * are supplied only by the core service's verified-free snapshots, so no static free list is kept here.
 */
export const CustomProviderPlugin = define({
  id: "hbtool.custom-provider",
  effect: Effect.fn(function* (ctx) {
    const custom = yield* CustomProvider.Service
    const bus = yield* Bus.Service
    const ready = { value: false }

    yield* ctx.integration.transform((editor) => {
      if (!ready.value) return
      const active = new Set(custom.list().map((provider) => provider.integrationID))
      for (const integration of editor.list()) {
        if (Hbtool.isCustomProvider(integration.id) && !active.has(integration.id)) editor.remove(integration.id)
      }
      for (const provider of custom.list()) {
        editor.update(provider.integrationID, (integration) => {
          integration.name = provider.name
        })
      }
    })

    yield* ctx.provider.transform((editor) => {
      if (!ready.value) return
      const active = new Set(custom.list().map((provider) => provider.integrationID))
      for (const record of editor.list()) {
        if (Hbtool.isCustomProvider(record.provider.id) && !active.has(record.provider.id))
          editor.remove(record.provider.id)
      }
      for (const provider of custom.list()) {
        const snapshot = custom.snapshot(provider.integrationID)
        editor.add({
          info: {
            id: Provider.ID.make(provider.integrationID),
            name: provider.name,
            activation: "enabled",
            package: "@opencode/ai/providers/openai-compatible",
            integrationID: Integration.ID.make(provider.integrationID),
            settings: {
              baseURL: provider.baseURL,
              provider: provider.integrationID,
              apiKey: provider.apiKey,
            },
          },
          models: snapshot?.models ?? [],
          sourceConnection: {
            type: "credential",
            id: provider.credentialID,
            label: provider.name,
            method: "key",
          },
        })
      }
    })

    const reload = () => ctx.integration.reload().pipe(Effect.andThen(ctx.provider.reload()))
    yield* bus.subscribe(CustomProvider.Event.Updated).pipe(
      // Discovery persists into the credential, so re-read it here before projecting: this instance may not
      // be the one that refreshed, and its loaded providers would otherwise keep the previous model list.
      Stream.runForEach(() => custom.load().pipe(Effect.andThen(reload))),
      Effect.forkScoped({ startImmediately: true }),
    )
    yield* bus.subscribe([Credential.Event.Updated, Credential.Event.Switched]).pipe(
      Stream.filter((event) => Hbtool.isCustomProvider(event.data.integrationID)),
      Stream.runForEach(() => custom.load()),
      Effect.forkScoped({ startImmediately: true }),
    )
    ready.value = true
    yield* reload()
  }),
}) satisfies PluginInternal.InternalPlugin
