/**
 * Arguments of a read, described once and used by three readers: the REST route (strings from the address), the MCP
 * tool (typed JSON) and the OpenAPI document.
 */
export interface Param {
  type: "string" | "integer" | "number" | "boolean";
  description: string;
  enum?: readonly string[];
  minimum?: number;
  maximum?: number;
  default?: string | number | boolean;
  required?: boolean;
  /** Part of the REST path instead of the query. */
  path?: boolean;
  example?: string | number;
}
export type Params = Record<string, Param>;
export type Input = Record<string, any>;

/** A mistake of the caller, with a text the caller (often a model) can act on. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string
  ) {
    super(message);
  }
}
export const badRequest = (message: string) => new ApiError(400, "bad_request", message);
export const notFound = (message: string) => new ApiError(404, "not_found", message);

/** Names a model mixes up between tools for "the text to look for". */
const SEARCH_NAMES = ["q", "query", "search"];
const MAX_TEXT = 200;

function convert(name: string, param: Param, raw: unknown): string | number | boolean {
  if (param.type === "string") {
    if (typeof raw === "object") throw badRequest(`"${name}" must be text.`);
    const text = String(raw).trim().slice(0, MAX_TEXT);
    if (param.enum && !param.enum.includes(text)) throw badRequest(`"${name}" must be one of: ${param.enum.join(", ")}.`);
    return text;
  }
  if (param.type === "boolean") {
    if (raw === true || raw === "true" || raw === "1") return true;
    if (raw === false || raw === "false" || raw === "0") return false;
    throw badRequest(`"${name}" must be true or false.`);
  }
  const value = typeof raw === "string" && raw.trim() !== "" ? Number(raw) : raw;
  if (typeof value !== "number" || !Number.isFinite(value) || (param.type === "integer" && !Number.isInteger(value))) {
    throw badRequest(`"${name}" must be ${param.type === "integer" ? "a whole number" : "a number"}.`);
  }
  if (param.minimum !== undefined && value < param.minimum) throw badRequest(`"${name}" must be at least ${param.minimum}.`);
  if (param.maximum !== undefined && value > param.maximum) throw badRequest(`"${name}" must be at most ${param.maximum}.`);
  return value;
}

/**
 * Checks what the caller sent. An unknown name is refused, never ignored: with a filter dropped in silence, the count of
 * everything would be read as the count of the filter.
 */
export function readParams(params: Params, sent: Record<string, unknown>): Input {
  const known = Object.keys(params);
  const text = known.find((name) => SEARCH_NAMES.includes(name));
  const input: Input = {};
  const unknown: string[] = [];
  for (const [name, value] of Object.entries(sent)) {
    if (value === undefined || value === null || value === "") continue;
    if (known.includes(name)) input[name] = convert(name, params[name], value);
    else if (text && SEARCH_NAMES.includes(name) && !sent[text]) input[text] = convert(text, params[text], value);
    else unknown.push(name);
  }
  if (unknown.length) {
    throw badRequest(
      `Unknown argument "${unknown.join('", "').slice(0, 200)}". ${known.length ? `Use: ${known.join(", ")}.` : "This takes none."}`
    );
  }
  for (const [name, param] of Object.entries(params)) {
    if (input[name] === undefined && param.default !== undefined) input[name] = param.default;
    if (param.required && input[name] === undefined) throw badRequest(`"${name}" is required.`);
  }
  return input;
}

/** JSON Schema of the arguments, for MCP. */
export function inputSchema(params: Params) {
  const required = Object.keys(params).filter((name) => params[name].required);
  return {
    type: "object" as const,
    properties: Object.fromEntries(
      Object.entries(params).map(([name, { required: _r, path: _p, example, ...schema }]) => [
        name,
        { ...schema, ...(example !== undefined ? { examples: [example] } : {}) },
      ])
    ),
    ...(required.length ? { required } : {}),
    additionalProperties: false,
  };
}
