import { expect, test } from "bun:test"
import { Duration, Effect } from "effect"
import { FetchHttpClient } from "effect/http"
import { ModelProbe } from "@opencode/core/model-probe"
import { Model } from "@opencode/schema/model"
import { Provider } from "@opencode/schema/provider"
import { testEffect } from "./lib/effect"

const it = testEffect(FetchHttpClient.layer)

const events = (...items: unknown[]) =>
  new Response(items.map((item) => `data: ${JSON.stringify(item)}\n\n`).join(""), {
    headers: { "content-type": "text/event-stream" },
  })

const target = (server: { readonly port?: number }, modelID: string): ModelProbe.Target => {
  if (server.port === undefined) throw new Error("server is not listening")
  return {
    providerID: Provider.ID.make("opencode"),
    providerName: "OpenCode",
    modelID: Model.ID.make(modelID),
    name: modelID,
    baseURL: `http://127.0.0.1:${server.port}`,
    apiKey: "test",
  }
}

it.live("accepts content and reasoning output", () =>
  Effect.gen(function* () {
    const server = yield* Effect.acquireRelease(
      Effect.sync(() =>
        Bun.serve({
          port: 0,
          async fetch(request) {
            const body = (await request.json()) as { model: string; stream: boolean; max_tokens: number }
            expect(request.headers.get("authorization")).toBe("Bearer test")
            expect(body.stream).toBe(true)
            expect(body.max_tokens).toBe(16)
            if (body.model === "content") return events({ choices: [{ delta: { content: "OK" } }] })
            if (body.model === "reasoning") return events({ choices: [{ delta: { reasoning: "thinking" } }] })
            if (body.model === "json")
              return Response.json({ choices: [{ message: { content: "OK" } }] })
            return new Response(null, { status: 404 })
          },
        }),
      ),
      (value) => Effect.sync(() => value.stop(true)),
    )

    const content = yield* ModelProbe.probe(target(server, "content"), Duration.seconds(1))
    const reasoning = yield* ModelProbe.probe(target(server, "reasoning"), Duration.seconds(1))
    const json = yield* ModelProbe.probe(target(server, "json"), Duration.seconds(1))

    expect(content).toEqual({ ok: true })
    expect(reasoning).toEqual({ ok: true })
    expect(json).toEqual({ ok: true })
  }),
)

it.live("rejects provider errors, waiting notices, and empty streams", () =>
  Effect.gen(function* () {
    const server = yield* Effect.acquireRelease(
      Effect.sync(() =>
        Bun.serve({
          port: 0,
          async fetch(request) {
            const body = (await request.json()) as { model: string }
            if (body.model === "error") return events({ error: { message: "free usage limit reached" } })
            if (body.model === "waiting") return events({ choices: [{ delta: { content: "Please wait, you are in queue" } }] })
            if (body.model === "prefix") return events({ choices: [{ delta: { content: "Rate" } }] }, { choices: [{ delta: { content: " limit exceeded" } }] })
            if (body.model === "empty") return events()
            if (body.model === "rate") return new Response(null, { status: 429 })
            if (body.model === "hang")
              return new Response(
                new ReadableStream({
                  start(controller) {
                    controller.enqueue(
                      new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ delta: { role: "assistant" } }] })}\n\n`),
                    )
                  },
                }),
                { headers: { "content-type": "text/event-stream" } },
              )
            return new Response(null, { status: 404 })
          },
        }),
      ),
      (value) => Effect.sync(() => value.stop(true)),
    )

    expect(yield* ModelProbe.probe(target(server, "error"), Duration.seconds(1))).toEqual({
      ok: false,
      reason: "provider error",
    })
    expect(yield* ModelProbe.probe(target(server, "waiting"), Duration.seconds(1))).toEqual({
      ok: false,
      reason: "provider waiting",
    })
    expect(yield* ModelProbe.probe(target(server, "prefix"), Duration.seconds(1))).toEqual({
      ok: false,
      reason: "provider waiting",
    })
    expect(yield* ModelProbe.probe(target(server, "empty"), Duration.seconds(1))).toEqual({
      ok: false,
      reason: "no output",
    })
    expect(yield* ModelProbe.probe(target(server, "rate"), Duration.seconds(1))).toEqual({
      ok: false,
      reason: "rate limited",
    })
    expect(yield* ModelProbe.probe(target(server, "hang"), Duration.millis(100))).toEqual({
      ok: false,
      reason: "timeout",
    })
  }),
)

test("the budget grows with the model count and keeps a floor", () => {
  expect(ModelProbe.budget(0)).toBe(10_000)
  expect(ModelProbe.budget(26)).toBe(10_000)
  expect(ModelProbe.budget(200)).toBe(32_000)
  expect(ModelProbe.budget(500)).toBe(80_000)
})

test("interleaves providers before splitting the work", () => {
  const models = [
    { providerID: "a", id: "a1" },
    { providerID: "a", id: "a2" },
    { providerID: "a", id: "a3" },
    { providerID: "b", id: "b1" },
    { providerID: "b", id: "b2" },
    { providerID: "c", id: "c1" },
  ]
  expect(ModelProbe.interleave(models).map((model) => model.id)).toEqual([
    "a1",
    "b1",
    "c1",
    "a2",
    "b2",
    "a3",
  ])
})

test("always assigns exactly seven workers", () => {
  const models = Array.from({ length: 26 }, (_, index) => index)
  const work = ModelProbe.batches(models)
  expect(work).toHaveLength(7)
  expect(work.map((batch) => batch.length)).toEqual([4, 4, 4, 4, 4, 3, 3])
  expect(work.flat()).toEqual(models)
  expect(ModelProbe.batches([1, 2, 3]).map((batch) => batch.length)).toEqual([1, 1, 1, 0, 0, 0, 0])
})
