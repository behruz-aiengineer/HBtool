export * as Hbtool from "./hbtool.js"

import { Model } from "@opencode/schema/model"
import { Provider } from "@opencode/schema/provider"
import type { IntegrationEditor } from "@opencode/plugin/effect/integration"
import type { ModelEditor } from "@opencode/plugin/effect/model"
import type { ProviderEditor } from "@opencode/plugin/effect/provider"

/** The OpenCode Zen provider ID. */
export const PROVIDER_ID = Provider.ID.make("opencode")
/** Custom provider IDs start with this prefix. */
export const CUSTOM_PROVIDER_PREFIX = "custom-"

type Catalog = readonly {
  readonly info: { readonly id: string }
  readonly models: readonly Model.Info[]
}[]

const key = (providerID: string, modelID: string) => `${providerID}/${modelID}`

/**
 * A model is free only when the catalog states a zero price for text input and output and for
 * both cache directions. An absent or empty price list is unknown, not free: callers must fail
 * closed instead of treating missing metadata as a zero price.
 */
export function isFree(model: Pick<Model.Info, "cost">) {
  if (model.cost.length === 0) return false
  return model.cost.every(
    (cost) => cost.input === 0 && cost.output === 0 && cost.cache.read === 0 && cost.cache.write === 0,
  )
}

/**
 * Checks if a provider ID is a custom provider.
 */
export function isCustomProvider(providerID: string): boolean {
  return providerID.startsWith(CUSTOM_PROVIDER_PREFIX)
}

/**
 * Only active, text-capable chat models from the Zen provider or custom providers with explicit zero pricing pass.
 * Deprecated aliases and models with incomplete metadata are rejected.
 */
export function isEligible(model: Pick<Model.Info, "providerID" | "type" | "status" | "cost" | "capabilities">) {
  const hasText = (values: readonly string[]) => values.some((value) => value.startsWith("text"))
  const isZen = model.providerID === PROVIDER_ID
  const isCustom = isCustomProvider(model.providerID)
  return (
    (isZen || isCustom) &&
    (model.type ?? "chat") === "chat" &&
    (model.status ?? "active") !== "deprecated" &&
    hasText(model.capabilities.input) &&
    hasText(model.capabilities.output) &&
    isFree(model)
  )
}

/**
 * Derives the authoritative allowlist from catalog data before configuration can override prices.
 * Includes Zen free models and custom provider free models.
 */
export function eligibleIDs(data: Catalog) {
  const allowed = new Set<string>()
  for (const provider of data) {
    const isZen = provider.info.id === PROVIDER_ID
    const isCustom = isCustomProvider(provider.info.id)
    if (!isZen && !isCustom) continue
    for (const model of provider.models) {
      if (isEligible(model)) {
        allowed.add(key(provider.info.id, model.id))
      }
    }
  }
  return allowed
}

/** Removes every provider except Zen and custom providers, then every unverified model. */
export function applyProviders(editor: ProviderEditor, allowed: ReadonlySet<string>) {
  for (const record of editor.list()) {
    const isZen = record.provider.id === PROVIDER_ID
    const isCustom = isCustomProvider(record.provider.id)
    if (!isZen && !isCustom) {
      editor.remove(record.provider.id)
      continue
    }
    for (const model of record.models.values()) {
      // Custom provider models come from a live verified-free snapshot, not the catalog allowlist.
      if (isCustom ? !isEligible(model) : !allowed.has(key(record.provider.id, model.id)))
        editor.models.remove(record.provider.id, model.id)
    }
  }
}

/** Mirrors {@link applyProviders} on the model layer, which is what sessions resolve. */
export function applyModels(editor: ModelEditor, allowed: ReadonlySet<string>) {
  for (const model of editor.list()) {
    const isZen = model.providerID === PROVIDER_ID
    const isCustom = isCustomProvider(model.providerID)
    if (!isZen && !isCustom) {
      editor.remove(model.providerID, model.id)
      continue
    }
    if (isCustom ? !isEligible(model) : !allowed.has(key(model.providerID, model.id)) || !isEligible(model)) {
      editor.remove(model.providerID, model.id)
      continue
    }
    model.enabled = true
  }
}

/** Hides every sign-in surface except OpenCode Zen and custom providers. */
export function applyIntegrations(editor: IntegrationEditor) {
  for (const integration of editor.list()) {
    const isZen = integration.id === PROVIDER_ID
    const isCustom = isCustomProvider(integration.id)
    if (!isZen && !isCustom) editor.remove(integration.id)
  }
}
