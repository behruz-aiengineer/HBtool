export * as CustomProvider from "./custom-provider.js"

import { Context, Effect, Layer, Result, Schema, Semaphore } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { Money } from "@opencode/schema/money"
import { Model } from "@opencode/schema/model"
import { Provider as ProviderSchema } from "@opencode/schema/provider"
import { makeLocationNode } from "@opencode/util/effect/app-node"
import { httpClient } from "@opencode/util/effect/app-node-platform"
import { Bus } from "./bus.js"
import { Credential } from "./credential.js"
import { Hbtool } from "./hbtool.js"
import { Integration } from "./integration.js"
import { ModelsDev } from "./models-dev.js"

const requestTimeout = "15 seconds"
const zero = Money.USDPerMillionTokens.zero

/** A free model the provider advertised during a successful refresh. */
export interface DiscoveredModel {
  readonly id: string
  readonly name: string
}

/** A connected custom provider, derived from one stored key credential. */
export interface Provider {
  readonly integrationID: string
  readonly credentialID: Credential.ID
  readonly name: string
  readonly baseURL: string
  readonly apiKey: string
  /** Only models whose price was verified zero. Replaced by every successful refresh. */
  readonly discovered: readonly DiscoveredModel[]
}

export interface Snapshot {
  readonly models: readonly Model.Info[]
}

export interface CreateInput {
  readonly name: string
  readonly baseURL: string
  readonly apiKey: string
}

export interface CreateResult {
  readonly integrationID: string
  readonly credentialID: Credential.ID
  readonly modelCount: number
  readonly error?: string
}

export interface RefreshResult {
  readonly integrationID: string
  readonly modelCount: number
  readonly error?: string
}

export const Event = {
  Updated: Bus.ephemeral({
    type: "custom-provider.updated",
    schema: { integrationID: Schema.optional(Schema.String) },
  }),
}

export interface Interface {
  /** Synchronous view for plugin transforms, which cannot yield. */
  readonly list: () => readonly Provider[]
  readonly snapshot: (integrationID: string) => Snapshot | undefined
  /** Re-reads credentials and drops snapshots whose endpoint or key changed. */
  readonly load: () => Effect.Effect<void>
  /** Discovers models for one provider, keeping the last good snapshot on failure. */
  readonly refresh: (integrationID: string) => Effect.Effect<RefreshResult>
  readonly create: (input: CreateInput) => Effect.Effect<CreateResult, InvalidError>
}

export class InvalidError extends Schema.TaggedError<InvalidError>()("CustomProvider.Invalid", {
  message: Schema.String,
}) {}

export class Service extends Context.Service<Service, Interface>()("@opencode/CustomProvider") {}

const DiscoveredModels = Schema.Array(
  Schema.Struct({
    id: Schema.NonEmptyString,
    name: Schema.String,
  }),
)

const Price = Schema.Union([Schema.String, Schema.Number])
const Item = Schema.Struct({
  id: Schema.String,
  name: Schema.optional(Schema.String),
  pricing: Schema.optional(
    Schema.Struct({
      prompt: Schema.optional(Price),
      completion: Schema.optional(Price),
    }),
  ),
})
export type CatalogItem = Schema.Schema.Type<typeof Item>

const Catalog = Schema.Union([
  Schema.Struct({ data: Schema.Array(Item) }),
  Schema.Array(Item),
])

const message = (cause: unknown) => {
  if (cause instanceof Error) return cause.message || String(cause)
  return String(cause)
}

const storedModels = (metadata: Record<string, unknown> | undefined) => {
  const decoded = Schema.decodeUnknownResult(DiscoveredModels)(metadata?.discovered)
  if (decoded._tag === "Failure") return []
  return decoded.success.map((model) => ({ id: model.id, name: model.name.trim() || model.id }))
}

const uniqueModels = (models: readonly DiscoveredModel[]) =>
  [...models.reduce((byID, model) => byID.set(model.id, model), new Map<string, DiscoveredModel>()).values()]

const sameModels = (left: readonly DiscoveredModel[], right: readonly DiscoveredModel[]) =>
  left.length === right.length &&
  left.every((model, index) => model.id === right[index]?.id && model.name === right[index]?.name)

const host = (url: string) => {
  try {
    return new URL(url).host.toLowerCase()
  } catch {
    return undefined
  }
}

/** The endpoint is the given base URL plus `/models`; a trailing `/v1` belongs to that path. */
const endpoint = (baseURL: string) => `${baseURL.replace(/\/+$/, "")}/models`

const price = (value: string | number | undefined) => {
  if (value === undefined) return undefined
  // An empty price string is missing evidence, not an explicit zero.
  if (typeof value === "string" && value.trim() === "") return undefined
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : undefined
}

/** OpenRouter-style prices are per token. They count as explicit evidence only when both sides are present. */
const responsePricing = (item: CatalogItem) => {
  const prompt = price(item.pricing?.prompt)
  const completion = price(item.pricing?.completion)
  if (prompt === undefined || completion === undefined) return undefined
  return { input: prompt, output: completion }
}

const freeModel = (providerID: string, id: string, name: string | undefined) => {
  const base = Model.Info.default(ProviderSchema.ID.make(providerID), Model.ID.make(id))
  return {
    ...base,
    name: name?.trim() || id,
    // Custom providers are OpenAI-compatible: keep the full default capabilities (tools and image
    // input), so these models can do everything a built-in chat model can.
    // Both text prices were verified zero, so the missing cache prices are zero too. An empty
    // cost list would be UNKNOWN and must never reach the free picker.
    cost: [{ input: zero, output: zero, cache: { read: zero, write: zero } }],
  }
}

/**
 * Keeps only models whose price is explicitly zero. The endpoint's own OpenRouter-style pricing
 * wins; otherwise the models.dev entry for the same host and model ID is used. A missing or
 * positive price is not free, so the model is left out instead of guessed.
 */
export function classifyModels(
  providerID: string,
  baseURL: string,
  items: readonly CatalogItem[],
  pricing: readonly ModelsDev.Pricing[],
) {
  const ownHost = host(baseURL)
  const known = new Map<string, { input: number; output: number }>()
  for (const entry of pricing) {
    if (ownHost === undefined || !entry.baseURLs.some((url) => host(url) === ownHost)) continue
    for (const model of entry.models) {
      known.set(String(model.id), { input: Number(model.input), output: Number(model.output) })
    }
  }
  return items.flatMap((item) => {
    const declared = responsePricing(item) ?? known.get(item.id)
    if (declared === undefined || declared.input !== 0 || declared.output !== 0) return []
    return [freeModel(providerID, item.id, item.name)]
  })
}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const credentials = yield* Credential.Service
    const modelsDev = yield* ModelsDev.Service
    const http = HttpClient.filterStatusOk(yield* HttpClient.HttpClient)
    const bus = yield* Bus.Service
    const providers: { current: readonly Provider[] } = { current: [] }
    const locks = new Map<string, Semaphore.Semaphore>()

    const publish = (integrationID?: string) =>
      bus.publish(Event.Updated, integrationID ? { integrationID } : {}, { global: true }).pipe(Effect.ignore)

    const load = Effect.fn("CustomProvider.load")(function* () {
      const all = yield* credentials.all()
      const next = all.flatMap((credential) => {
        if (!Hbtool.isCustomProvider(credential.integrationID) || credential.value.type !== "key") return []
        const baseURL = credential.value.metadata?.baseURL
        if (typeof baseURL !== "string" || baseURL === "") return []
        return [
          {
            integrationID: credential.integrationID,
            credentialID: credential.id,
            name: credential.label,
            baseURL,
            apiKey: credential.value.key,
            discovered: uniqueModels(storedModels(credential.value.metadata)),
          },
        ]
      })
      const changed =
        next.length !== providers.current.length ||
        next.some((provider) => {
          const previous = providers.current.find((item) => item.integrationID === provider.integrationID)
          return (
            !previous ||
            previous.credentialID !== provider.credentialID ||
            previous.name !== provider.name ||
            previous.baseURL !== provider.baseURL ||
            previous.apiKey !== provider.apiKey ||
            !sameModels(previous.discovered, provider.discovered)
          )
        })
      providers.current = next
      if (changed) yield* publish()
    })

    const discover = Effect.fn("CustomProvider.discover")(function* (provider: Provider) {
      const response = yield* http
        .execute(
          HttpClientRequest.get(endpoint(provider.baseURL)).pipe(
            HttpClientRequest.acceptJson,
            HttpClientRequest.bearerToken(provider.apiKey),
          ),
        )
        .pipe(Effect.timeout(requestTimeout))
      const body = yield* response.json
      const decoded = Schema.decodeUnknownResult(Catalog)(body)
      if (decoded._tag === "Failure") return yield* Effect.fail(new InvalidError({ message: "Invalid model catalog" }))
      return decoded.success instanceof Array ? decoded.success : decoded.success.data
    })

    const refresh = Effect.fn("CustomProvider.refresh")(function* (integrationID: string): Effect.fn.Return<RefreshResult> {
      // Credentials are shared, so another Location or process may have stored a newer catalog.
      yield* load()
      const provider = providers.current.find((item) => item.integrationID === integrationID)
      if (!provider) return { integrationID, modelCount: 0, error: "Custom provider not found" }
      const lock = locks.get(integrationID) ?? Semaphore.makeUnsafe(1)
      locks.set(integrationID, lock)
      return yield* lock.withPermit(
        Effect.gen(function* () {
          const result = yield* Effect.gen(function* () {
            const items = yield* discover(provider)
            const pricing = modelsDev.pricing
              ? yield* modelsDev.pricing().pipe(Effect.catchCause(() => Effect.succeed([])))
              : []
            return classifyModels(provider.integrationID, provider.baseURL, items, pricing)
          }).pipe(Effect.result)
          // A failed check keeps the last saved free list; withdrawn models stay until a check proves it.
          if (Result.isFailure(result))
            return { integrationID, modelCount: provider.discovered.length, error: message(result.failure) }
          // The endpoint's current list is authoritative: saving it replaces the previous one, so withdrawn
          // free models leave the picker and newly added ones appear.
          const discovered = uniqueModels(
            result.success.map((model) => ({ id: String(model.id), name: model.name.trim() || String(model.id) })),
          )
          if (sameModels(provider.discovered, discovered)) return { integrationID, modelCount: discovered.length }
          const credential = yield* credentials.get(provider.credentialID)
          if (!credential || credential.value.type !== "key")
            return { integrationID, modelCount: provider.discovered.length, error: "Custom provider credential not found" }
          yield* credentials.update(provider.credentialID, {
            value: Credential.Key.make({
              type: "key",
              key: credential.value.key,
              metadata: { ...credential.value.metadata, discovered },
            }),
          })
          yield* load()
          return { integrationID, modelCount: discovered.length }
        }),
      )
    })

    const create = Effect.fn("CustomProvider.create")(function* (input: CreateInput) {
      const name = input.name.trim()
      const baseURL = input.baseURL.trim().replace(/\/+$/, "")
      const apiKey = input.apiKey.trim()
      if (!name) return yield* new InvalidError({ message: "Display name is required" })
      if (!apiKey) return yield* new InvalidError({ message: "API key is required" })
      if (!URL.canParse(baseURL)) return yield* new InvalidError({ message: "Enter a valid base URL" })
      const parsed = new URL(baseURL)
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:")
        return yield* new InvalidError({ message: "Base URL must use http or https" })
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "provider"
      const used = new Set([
        ...providers.current.map((provider) => provider.integrationID),
        ...(yield* credentials.all()).map((credential) => credential.integrationID),
      ])
      let integrationID = Hbtool.CUSTOM_PROVIDER_PREFIX + slug
      for (let suffix = 2; used.has(integrationID); suffix++) integrationID = `${Hbtool.CUSTOM_PROVIDER_PREFIX}${slug}-${suffix}`
      const credential = yield* credentials.create({
        integrationID: Integration.ID.make(integrationID),
        label: name,
        value: Credential.Key.make({ type: "key", key: apiKey, metadata: { baseURL } }),
      })
      yield* load()
      const refreshed = yield* refresh(integrationID)
      return {
        integrationID,
        credentialID: credential.id,
        modelCount: refreshed.modelCount,
        ...(refreshed.error ? { error: refreshed.error } : {}),
      }
    })

    yield* load()

    return Service.of({
      list: () => providers.current,
      snapshot: (integrationID) => {
        const provider = providers.current.find((item) => item.integrationID === integrationID)
        if (!provider || provider.discovered.length === 0) return undefined
        return {
          models: provider.discovered.map((model) => freeModel(provider.integrationID, model.id, model.name)),
        }
      },
      load,
      refresh,
      create,
    })
  }),
)

export const node = makeLocationNode({
  service: Service,
  layer,
  deps: [Credential.node, ModelsDev.node, Bus.node, httpClient],
})
