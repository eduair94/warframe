/**
 * The public addresses of the site and of this API, in one place. Everything handed to other programs (links in
 * answers, the OpenAPI document, mails, the MCP server card) uses these, so moving to another domain is a change of
 * environment and not of code.
 */
const clean = (value: string | undefined, fallback: string): string => (value || fallback).trim().replace(/\/+$/, "");

/** Where people read the site. */
export const siteOrigin = (): string => clean(process.env.SITE_URL, "https://warframe-app.digitalshopuy.com");

/** Where programs call the API and the MCP server. */
export const apiOrigin = (): string => clean(process.env.PUBLIC_API_URL, "https://warframe.digitalshopuy.com");
