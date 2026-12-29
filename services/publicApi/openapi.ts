import { apiOrigin, siteOrigin } from "../publicOrigin";
import type { Param } from "./params";
import { REGISTRY } from "./registry";

export const API_VERSION = "1.0.0";

const schemaOf = ({ type, enum: values, minimum, maximum, default: fallback }: Param) => ({
  type,
  ...(values ? { enum: values } : {}),
  ...(minimum !== undefined ? { minimum } : {}),
  ...(maximum !== undefined ? { maximum } : {}),
  ...(fallback !== undefined ? { default: fallback } : {}),
});

const errorAnswer = (description: string) => ({
  description,
  content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
});

/** The OpenAPI 3.1 document, built from the registry on each call: there is nothing to keep in step by hand. */
export function openApi() {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const read of REGISTRY) {
    const params = Object.entries(read.params);
    const inBody = read.method === "PUT" ? params.filter(([, param]) => !param.path) : [];
    paths[`/v1${read.path}`] = {
      ...paths[`/v1${read.path}`],
      [read.method.toLowerCase()]: {
        operationId: read.name,
        summary: read.title,
        description: `${read.description}${read.access === "write" ? " Needs a key with the alerts:write scope." : ""}`,
        security: read.access === "public" ? [{}, { key: [] }] : [{ key: [] }],
        parameters: params
          .filter(([name]) => !inBody.some(([other]) => other === name))
          .map(([name, param]) => ({
            name,
            in: param.path ? "path" : "query",
            required: !!param.required,
            description: param.description,
            schema: schemaOf(param),
            ...(param.example !== undefined ? { example: param.example } : {}),
          })),
        ...(inBody.length
          ? {
              requestBody: {
                content: {
                  "application/json": {
                    schema: {
                      type: "object",
                      properties: Object.fromEntries(
                        inBody.map(([name, param]) => [name, { ...schemaOf(param), description: param.description }])
                      ),
                    },
                  },
                },
              },
            }
          : {}),
        responses: {
          200: { description: "The record or the list.", content: { "application/json": { schema: { type: "object" } } } },
          400: errorAnswer("An argument is wrong or unknown."),
          ...(read.access === "public" ? {} : { 401: errorAnswer("There is no valid key.") }),
          404: errorAnswer("There is no such record."),
          429: errorAnswer("Over the limit. Wait for the seconds in Retry-After."),
        },
      },
    };
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "Warframe Market Analytics API",
      version: API_VERSION,
      description: `Prices, trends, relic and set values, riven statistics, drops and guides of ${siteOrigin()}. Reads marked public work without a key. A free account gives a key: ${siteOrigin()}/developers. Prices are platinum.`,
    },
    servers: [{ url: apiOrigin() }],
    paths,
    components: {
      securitySchemes: { key: { type: "http", scheme: "bearer", description: "A key from your account. X-API-Key works too." } },
      schemas: {
        Error: {
          type: "object",
          properties: {
            error: { type: "object", properties: { code: { type: "string" }, message: { type: "string" } }, required: ["code", "message"] },
          },
          required: ["error"],
        },
      },
    },
  };
}
