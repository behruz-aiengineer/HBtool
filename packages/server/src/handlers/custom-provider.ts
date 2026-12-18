import { LocationServiceMap } from "@opencode/core/location-service-map"
import { CustomProvider } from "@opencode/core/custom-provider"
import { ModelProbe } from "@opencode/core/model-probe"
import { InvalidRequestError } from "@opencode/protocol/errors"
import type { CreatePayload, RefreshPayload } from "@opencode/protocol/groups/custom-provider"
import { Effect, Layer, Stream } from "effect"
import { HttpClient, type HttpServerRequest } from "effect/http"
import { requestRef } from "../location"

/** `customProvider.*` in the `server.experimental` group. */
export const makeCustomProvider = Effect.gen(function* () {
  const custom = yield* CustomProvider.Service
  const locations = yield* LocationServiceMap.Service
  const http = yield* HttpClient.HttpClient
  return {
    create: (payload: CreatePayload) =>
      custom.create(payload).pipe(
        Effect.mapError((error) => new InvalidRequestError({ message: error.message })),
      ),
    refresh: (payload: RefreshPayload) => custom.refresh(payload.integrationID),
    probe: (request: HttpServerRequest.HttpServerRequest) =>
      Effect.succeed(
        ModelProbe.stream().pipe(
          Stream.provide(locations.get(requestRef(request))),
          Stream.provide(Layer.succeed(HttpClient.HttpClient, http)),
          Stream.orDie,
        ),
      ),
  }
})
