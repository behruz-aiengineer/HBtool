import { expect, test } from "bun:test"
import { Model } from "@opencode/schema/model"
import { Money } from "@opencode/schema/money"
import { Provider } from "@opencode/schema/provider"
import { classifyModels, type CatalogItem } from "../src/custom-provider"
import { Hbtool } from "../src/hbtool"
import type { ModelsDev } from "../src/models-dev"

const usd = (value: number) => Money.USDPerMillionTokens.make(value)

const item = (
  id: string,
  pricing?: { readonly prompt?: string | number; readonly completion?: string | number },
  name?: string,
): CatalogItem => ({ id, ...(name === undefined ? {} : { name }), ...(pricing ? { pricing } : {}) })

const evidence = (baseURL: string, models: readonly { id: string; input: number; output: number }[]): ModelsDev.Pricing => ({
  providerID: Provider.ID.make("groq"),
  baseURLs: [baseURL],
  models: models.map((model) => ({
    id: Model.ID.make(model.id),
    input: usd(model.input),
    output: usd(model.output),
  })),
})

const classify = (items: readonly CatalogItem[], pricing: readonly ModelsDev.Pricing[] = []) =>
  classifyModels("custom-groq", "https://api.groq.com/openai/v1", items, pricing)

test("explicit zero response pricing is authoritative even when the catalog disagrees", () => {
  const models = classify(
    [item("llama-free", { prompt: "0", completion: 0 })],
    [evidence("https://api.groq.com/openai/v1", [{ id: "llama-free", input: 1, output: 2 }])],
  )
  expect(models.map((model) => model.id)).toEqual([Model.ID.make("llama-free")])
  expect(models[0]?.providerID).toBe(Provider.ID.make("custom-groq"))
  expect(Hbtool.isFree(models[0]!)).toBe(true)
  expect(Hbtool.isEligible(models[0]!)).toBe(true)
})

test("positive, incomplete, or blank response pricing is not free", () => {
  expect(classify([item("paid", { prompt: "0.5", completion: 0 })])).toEqual([])
  expect(classify([item("incomplete", { prompt: 0 })])).toEqual([])
  expect(classify([item("blank", { prompt: " ", completion: "" })])).toEqual([])
  expect(classify([item("negative", { prompt: -1, completion: 0 })])).toEqual([])
})

test("models.dev supplies pricing only for an explicit same-host zero", () => {
  expect(
    classify(
      [item("llama-free")],
      [evidence("https://api.groq.com/openai/v1", [{ id: "llama-free", input: 0, output: 0 }])],
    ).map((model) => model.id),
  ).toEqual([Model.ID.make("llama-free")])
  expect(
    classify(
      [item("llama-paid")],
      [evidence("https://api.groq.com/openai/v1", [{ id: "llama-paid", input: 0, output: 0.1 }])],
    ),
  ).toEqual([])
  expect(
    classify(
      [item("llama-free")],
      [evidence("https://api.other.example/v1", [{ id: "llama-free", input: 0, output: 0 }])],
    ),
  ).toEqual([])
})

test("a missing price is unknown, never free, even when the name says free", () => {
  expect(classify([item("some-model:free", undefined, "Some Model (free)")])).toEqual([])
  expect(classify([item("some-model")])).toEqual([])
})
