import { ModelProbe } from "@opencode/schema/model-probe"
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiSchema, OpenApi } from "effect/http-api"
import { InvalidRequestError } from "../errors.js"
import { LocationQuery, locationQueryOpenApi } from "./location.js"

const EXPERIMENTAL = "Experimental: may change without compatibility guarantees."

const annotations = (identifier: string, summary: string, description: string) =>
  OpenApi.annotations({
    identifier: `experimental.customProvider.${identifier}`,
    summary,
    description: `${description} ${EXPERIMENTAL}`,
    transform: (operation) => ({ ...operation, tags: ["experimental"] }),
  })

export const CreatePayload = Schema.Struct({
  name: Schema.NonEmptyString,
  baseURL: Schema.NonEmptyString,
  apiKey: Schema.NonEmptyString,
}).annotate({ identifier: "CustomProvider.CreatePayload" })
export type CreatePayload = typeof CreatePayload.Type

export const CreateResponse = Schema.Struct({
  integrationID: Schema.String,
  credentialID: Schema.String,
  modelCount: Schema.Number,
  error: Schema.optional(Schema.String),
}).annotate({ identifier: "CustomProvider.CreateResponse" })
export type CreateResponse = typeof CreateResponse.Type

export const RefreshPayload = Schema.Struct({
  integrationID: Schema.String,
}).annotate({ identifier: "CustomProvider.RefreshPayload" })
export type RefreshPayload = typeof RefreshPayload.Type

export const RefreshResponse = Schema.Struct({
  integrationID: Schema.String,
  modelCount: Schema.Number,
  error: Schema.optional(Schema.String),
}).annotate({ identifier: "CustomProvider.RefreshResponse" })
export type RefreshResponse = typeof RefreshResponse.Type

export const CustomProviderEndpoints = [
  HttpApiEndpoint.post("customProvider.create", "/api/experimental/custom-provider/create", {
    payload: CreatePayload,
    success: CreateResponse,
    error: [InvalidRequestError],
  }).annotateMerge(
    annotations("create", "Add a custom provider", "Stores an OpenAI-compatible provider and discovers its free models."),
  ),
  HttpApiEndpoint.post("customProvider.refresh", "/api/experimental/custom-provider/refresh", {
    payload: RefreshPayload,
    success: RefreshResponse,
    error: [InvalidRequestError],
  }).annotateMerge(
    annotations("refresh", "Refresh custom provider models", "Re-reads one custom provider's model catalog."),
  ),
  HttpApiEndpoint.get("customProvider.probe", "/api/experimental/custom-provider/probe", {
    query: LocationQuery,
    success: HttpApiSchema.StreamSse({ data: ModelProbe.Event }),
  })
    .annotateMerge(locationQueryOpenApi)
    .annotateMerge(
      annotations(
        "probe",
        "Probe free models",
        "Checks every free model with one live request and streams the models that answer.",
      ),
    ),
] as const
