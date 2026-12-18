export * as ModelProbe from "./model-probe.js"

import { Clock, Duration, Effect, Cause, Option, Queue, Ref, Stream } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { makeParser, type Parser } from "effect/encoding/Sse"
import { Event, WORKERS } from "@opencode/schema/model-probe"
import { Hbtool } from "./hbtool.js"
import { Model } from "./model.js"
import { Provider } from "./provider.js"

export { WORKERS } from "@opencode/schema/model-probe"

const MIN_BUDGET_MS = 10_000
const BUDGET_PER_MODEL_MS = 160
const MAX_WAITING_LENGTH = 240

// A provider is queued only when its whole short reply starts with a wait or limit notice. A real
// answer, including reasoning, always passes; a rejected model never makes it into the picker.
const WAITING = [
  "please wait",
  "wait",
  "waiting",
  "queue",
  "queued",
  "queueing",
  "in queue",
  "in the queue",
  "in line",
  "in the line",
  "rate limit",
  "rate limited",
  "too many requests",
  "try again",
  "temporarily unavailable",
  "temporarily busy",
  "overloaded",
  "high demand",
  "server busy",
  "server is busy",
]

/** The whole verification budget grows with the model count: 200 models ≈ 32s, 500 ≈ 80s. */
export function budget(count: number) {
  return Math.max(MIN_BUDGET_MS, count * BUDGET_PER_MODEL_MS)
}

/**
 * Round-robins providers so a slow provider cannot take a worker down with its whole catalogue.
 * Models keep their provider's order.
 */
export function interleave<A extends { readonly providerID: string }>(models: readonly A[]) {
  const groups = new Map<string, A[]>()
  for (const model of models) {
    const group = groups.get(model.providerID)
    if (group) group.push(model)
    else groups.set(model.providerID, [model])
  }
  const lists = Array.from(groups.values())
  const longest = lists.reduce((max, list) => Math.max(max, list.length), 0)
  const result: A[] = []
  for (let index = 0; index < longest; index++) {
    for (const list of lists) {
      const model = list[index]
      if (model) result.push(model)
    }
  }
  return result
}

/** Splits the interleaved sequence into exactly the requested number of contiguous workers. */
export function batches<A>(models: readonly A[], count = WORKERS): A[][] {
  const base = Math.floor(models.length / count)
  const extra = models.length % count
  let offset = 0
  return Array.from({ length: count }, (_, index) => {
    const size = base + (index < extra ? 1 : 0)
    const batch = models.slice(offset, offset + size)
    offset += size
    return batch
  })
}

export interface Target {
  readonly providerID: Model.Info["providerID"]
  readonly providerName: string
  readonly modelID: Model.Info["id"]
  readonly name: string
  readonly baseURL?: string
  readonly apiKey?: string
}

export interface Result {
  readonly ok: boolean
  readonly reason?: string
}

export function targets(
  models: readonly Model.Info[],
  providerNames: ReadonlyMap<Model.Info["providerID"], string>,
): Target[] {
  return models.flatMap((model) => {
    if (model.experimental?.speed || !Hbtool.isEligible(model)) return []
    const baseURL = model.settings?.baseURL
    const apiKey = model.settings?.apiKey
    return [
      {
        providerID: model.providerID,
        providerName: providerNames.get(model.providerID) ?? model.providerID,
        modelID: model.id,
        name: model.name,
        baseURL: typeof baseURL === "string" && baseURL.trim() !== "" ? baseURL : undefined,
        apiKey: typeof apiKey === "string" && apiKey !== "" ? apiKey : undefined,
      },
    ]
  })
}

interface ParserState {
  parser: Parser
  text: string
  output: boolean
  error: boolean
  reason: string
}

const parserState = () => {
  const state: ParserState = {
    parser: undefined as unknown as Parser,
    text: "",
    output: false,
    error: false,
    reason: "",
  }
  state.parser = makeParser((event) => {
    if (state.output || state.error) return
    if (event._tag !== "Event") return
    const payload = json(event.data)
    if (payload === undefined) return
    if (hasError(payload)) {
      state.error = true
      state.reason = "provider error"
      return
    }
    const text = outputText(payload)
    if (text === "") return
    state.text += text
    if (waiting(state.text)) {
      state.error = true
      state.reason = "provider waiting"
      return
    }
    if (!pendingWaiting(state.text)) state.output = true
  })
  return state
}

const json = (input: string) => {
  try {
    return JSON.parse(input) as unknown
  } catch {
    return undefined
  }
}

const record = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined

const hasError = (payload: unknown) => {
  const value = record(payload)
  return value !== undefined && value.error !== undefined && value.error !== null
}

/** Reads every OpenAI-compatible output field, including reasoning and thinking deltas. */
const outputText = (payload: unknown) => {
  const value = record(payload)
  if (!value || !Array.isArray(value.choices)) return ""
  return value.choices
    .flatMap((choice) => {
      const item = record(choice)
      if (!item) return []
      return [contentText(item.delta), contentText(item.message)]
    })
    .join("")
}

const contentText = (value: unknown) => {
  const content = record(value)
  if (!content) return ""
  return [content.content, content.reasoning, content.reasoning_content, content.thinking]
    .flatMap((field) => {
      if (typeof field === "string") return [field]
      if (!Array.isArray(field)) return []
      return field.flatMap((part) => {
        const item = record(part)
        return item && typeof item.text === "string" ? [item.text] : []
      })
    })
    .join("")
}

const waitingText = (text: string) =>
  text
    .trim()
    .toLowerCase()
    .replace(/^[\s\-–—•*\d]+/, "")

export function waiting(text: string) {
  const value = waitingText(text)
  return value !== "" && value.length <= MAX_WAITING_LENGTH && WAITING.some((phrase) => value.startsWith(phrase))
}

/** True while a short reply may still turn into a wait or limit notice once more text arrives. */
const pendingWaiting = (text: string) => {
  const value = waitingText(text)
  if (value === "" || value.length > MAX_WAITING_LENGTH) return false
  return WAITING.some((phrase) => phrase.startsWith(value) || value.startsWith(phrase))
}

const reason = (cause: Cause.Cause<unknown>) => Cause.prettyErrors(cause)[0]?.message ?? Cause.pretty(cause)

/**
 * Sends one streaming chat request and succeeds on the first non-empty content or reasoning delta.
 * A non-2xx status, an error payload, a short queue/limit notice, or no output is a failure.
 */
export function probe(
  target: Target,
  timeout: Duration.Duration,
): Effect.Effect<Result, never, HttpClient.HttpClient> {
  const rawBaseURL = target.baseURL
  const apiKey = target.apiKey
  if (!rawBaseURL || !apiKey) return Effect.succeed({ ok: false, reason: "missing credentials" })
  const baseURL = rawBaseURL.replace(/\/+$/, "")
  return Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient
    const response = yield* client.execute(
      HttpClientRequest.post(`${baseURL}/chat/completions`).pipe(
        HttpClientRequest.bearerToken(apiKey),
        HttpClientRequest.accept("text/event-stream"),
        HttpClientRequest.bodyJsonUnsafe({
          model: target.modelID,
          messages: [{ role: "user", content: "Reply with OK." }],
          stream: true,
          max_tokens: 16,
        }),
      ),
    )
    if (response.status < 200 || response.status >= 300)
      return { ok: false, reason: response.status === 429 ? "rate limited" : `http ${response.status}` }
    if (!(response.headers["content-type"] ?? "").includes("text/event-stream")) {
      const text = yield* response.text
      const payload = json(text)
      return payload !== undefined && !hasError(payload) && outputText(payload) !== "" && !waiting(outputText(payload))
        ? { ok: true }
        : { ok: false, reason: "no output" }
    }
    const found = yield* response.stream.pipe(
      Stream.decodeText(),
      Stream.mapAccum(parserState, (state, chunk) => {
        state.parser.feed(chunk)
        return [state, [state]] as const
      }),
      Stream.takeUntil((state) => state.output || state.error),
      Stream.runLast,
    )
    if (Option.isNone(found)) return { ok: false, reason: "no output" }
    if (found.value.error) return { ok: false, reason: found.value.reason }
    if (found.value.output || (found.value.text.trim() !== "" && !waiting(found.value.text))) return { ok: true }
    return { ok: false, reason: "no output" }
  }).pipe(
    Effect.timeoutOption(timeout),
    Effect.map(Option.getOrElse(() => ({ ok: false, reason: "timeout" }))),
    Effect.catchCause((cause) => Effect.succeed({ ok: false, reason: reason(cause) })),
  )
}

/**
 * Probes every eligible free model exactly once, with a fixed pool of workers. Results stream as
 * they settle, so the client can show working models while slower checks are still running.
 */
export function stream(): Stream.Stream<Event, never, Model.Service | Provider.Service | HttpClient.HttpClient> {
  return Stream.callback((queue) =>
    Effect.gen(function* () {
      const models = yield* Model.Service
      const providers = yield* Provider.Service
      const available = yield* models.available(["chat"])
      const providerNames = new Map((yield* providers.available()).map((provider) => [provider.id, provider.name]))
      const probes = interleave(targets(available, providerNames))
      const work = batches(probes)
      const started = yield* Clock.currentTimeMillis
      const limit = budget(probes.length)
      const passed = yield* Ref.make(0)

      yield* Queue.offer(queue, { type: "started", total: probes.length, workers: WORKERS })
      yield* Effect.forEach(
        work,
        (batch) =>
          Effect.gen(function* () {
            for (let index = 0; index < batch.length; index++) {
              const target = batch[index]!
              const remaining = limit - ((yield* Clock.currentTimeMillis) - started)
              const allowance = remaining / (batch.length - index)
              const result =
                allowance > 0
                  ? yield* probe(target, Duration.millis(allowance))
                  : { ok: false, reason: "budget exhausted" }
              if (result.ok) yield* Ref.update(passed, (value) => value + 1)
              yield* Queue.offer(queue, {
                type: "probe",
                providerID: target.providerID,
                providerName: target.providerName,
                modelID: target.modelID,
                name: target.name,
                ok: result.ok,
                ...(result.reason ? { reason: result.reason } : {}),
              })
            }
          }),
        { concurrency: WORKERS, discard: true },
      )
      yield* Queue.offer(queue, { type: "finished", total: probes.length, passed: yield* Ref.get(passed) })
      yield* Queue.end(queue)
    }),
  )
}
