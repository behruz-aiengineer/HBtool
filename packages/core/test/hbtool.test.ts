import { expect, test } from "bun:test"
import { Hbtool } from "../src/hbtool"
import { Model } from "@opencode/schema/model"
import { Money } from "@opencode/schema/money"
import { Provider } from "@opencode/schema/provider"
import type { IntegrationEditor } from "@opencode/plugin/effect/integration"
import type { ModelEditor } from "@opencode/plugin/effect/model"
import type { ProviderEditor } from "@opencode/plugin/effect/provider"

const usd = (value: number) => Money.USDPerMillionTokens.make(value)
const zero = { input: usd(0), output: usd(0), cache: { read: usd(0), write: usd(0) } } satisfies Model.Cost

const free = (id: string, providerID = Hbtool.PROVIDER_ID) => ({
  ...Model.Info.default(providerID, Model.ID.make(id)),
  cost: [zero],
  capabilities: { tools: false, input: ["text/plain"], output: ["text/plain"] },
})
const paid = (id: string) => ({ ...free(id), cost: [{ ...zero, input: usd(1), output: usd(2) }] })

test("a zero-cost model is free, but missing or nonzero cost fails closed", () => {
  expect(Hbtool.isFree({ cost: [] })).toBe(false)
  expect(Hbtool.isFree({ cost: [zero] })).toBe(true)
  expect(Hbtool.isFree({ cost: [{ ...zero, input: usd(1) }] })).toBe(false)
  expect(Hbtool.isFree({ cost: [{ ...zero, cache: { read: usd(0), write: usd(0.5) } }] })).toBe(false)
  expect(Hbtool.isFree({ cost: [zero, { ...zero, output: usd(2) }] })).toBe(false)
})

test("eligibility requires active free text chat from the Zen provider", () => {
  expect(Hbtool.isEligible(free("free-chat"))).toBe(true)
  expect(Hbtool.isEligible(paid("paid-chat"))).toBe(false)
  expect(Hbtool.isEligible(free("foreign", Provider.ID.make("anthropic")))).toBe(false)
  expect(Hbtool.isEligible({ ...free("old"), status: "deprecated" })).toBe(false)
  expect(Hbtool.isEligible({ ...free("image"), type: "image" })).toBe(false)
  expect(Hbtool.isEligible({ ...free("no-text"), capabilities: { tools: false, input: [], output: [] } })).toBe(false)
})

test("the allowlist comes only from free Zen catalog entries", () => {
  const data = [
    {
      info: { id: "opencode" },
      models: [free("free-chat"), paid("paid-chat"), { ...free("old"), status: "deprecated" as const }],
    },
    { info: { id: "other" }, models: [free("other", Provider.ID.make("other"))] },
  ]
  expect([...Hbtool.eligibleIDs(data)]).toEqual(["opencode/free-chat"])
  expect(Hbtool.eligibleIDs([{ info: { id: "other" }, models: [] }]).size).toBe(0)
})

test("provider and model transforms keep only allowlisted models", () => {
  const allowed = Hbtool.eligibleIDs([{ info: { id: "opencode" }, models: [free("free-chat")] }])
  const providers = [
    {
      provider: Provider.Info.empty(Hbtool.PROVIDER_ID),
      models: new Map([
        [Model.ID.make("free-chat"), free("free-chat")],
        [Model.ID.make("paid-chat"), paid("paid-chat")],
      ]),
    },
    {
      provider: Provider.Info.empty(Provider.ID.make("other")),
      models: new Map([[Model.ID.make("other"), free("other", Provider.ID.make("other"))]]),
    },
  ]
  const providerEditor = {
    list: () => providers,
    remove: (id: string) => {
      const index = providers.findIndex((item) => item.provider.id === id)
      if (index >= 0) providers.splice(index, 1)
    },
    models: {
      remove: (id: string, modelID: string) =>
        providers.find((item) => item.provider.id === id)?.models.delete(Model.ID.make(modelID)),
    },
  } as unknown as ProviderEditor
  Hbtool.applyProviders(providerEditor, allowed)
  expect(providers.map((item) => item.provider.id)).toEqual([Hbtool.PROVIDER_ID])
  expect([...providers[0]!.models.keys()]).toEqual([Model.ID.make("free-chat")])

  const models = [free("free-chat"), paid("paid-chat")]
  const modelEditor = {
    list: () => models,
    remove: (_id: string, modelID: string) => {
      const index = models.findIndex((model) => model.id === modelID)
      if (index >= 0) models.splice(index, 1)
    },
  } as unknown as ModelEditor
  Hbtool.applyModels(modelEditor, allowed)
  expect(models.map((model) => model.id)).toEqual([Model.ID.make("free-chat")])
  expect(models[0]!.enabled).toBe(true)
})

test("custom providers keep only verified free models", () => {
  const custom = Provider.ID.make("custom-demo")
  const providers = [
    {
      provider: Provider.Info.empty(custom),
      models: new Map([
        [Model.ID.make("free-chat"), free("free-chat", custom)],
        [Model.ID.make("paid-chat"), paid("paid-chat")],
      ]),
    },
  ]
  const providerEditor = {
    list: () => providers,
    remove: (id: string) => {
      const index = providers.findIndex((item) => item.provider.id === id)
      if (index >= 0) providers.splice(index, 1)
    },
    models: {
      remove: (id: string, modelID: string) =>
        providers.find((item) => item.provider.id === id)?.models.delete(Model.ID.make(modelID)),
    },
  } as unknown as ProviderEditor
  Hbtool.applyProviders(providerEditor, new Set())
  expect(providers.map((item) => item.provider.id)).toEqual([custom])
  expect([...providers[0]!.models.keys()]).toEqual([Model.ID.make("free-chat")])

  const models = [free("free-chat", custom), paid("paid-chat")]
  const modelEditor = {
    list: () => models,
    remove: (_id: string, modelID: string) => {
      const index = models.findIndex((model) => model.id === modelID)
      if (index >= 0) models.splice(index, 1)
    },
  } as unknown as ModelEditor
  Hbtool.applyModels(modelEditor, new Set())
  expect(models.map((model) => model.id)).toEqual([Model.ID.make("free-chat")])
})

test("sign-in surfaces other than Zen and custom providers are removed", () => {
  const integrations = [{ id: Hbtool.PROVIDER_ID }, { id: "anthropic" }, { id: "custom-demo" }]
  const editor = {
    list: () => integrations,
    remove: (id: string) => {
      const index = integrations.findIndex((item) => item.id === id)
      if (index >= 0) integrations.splice(index, 1)
    },
  } as unknown as IntegrationEditor
  Hbtool.applyIntegrations(editor)
  expect(integrations.map((item) => item.id)).toEqual([Hbtool.PROVIDER_ID, "custom-demo"])
})
