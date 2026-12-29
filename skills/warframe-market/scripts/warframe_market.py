#!/usr/bin/env python3
"""Warframe Market Analytics from the command line, for AI agents and scripts.

Standard library only (Python 3.8+). The commands are the operations of the API's own OpenAPI document, so this file does
not fall behind when the API grows:

  warframe_market.py list                          every command, with what it needs
  warframe_market.py help get_item                 the arguments of one command
  warframe_market.py get_item slug=ash_prime_set   run it

A key (free: https://warframe-app.digitalshopuy.com/developers) is read from WARFRAME_MARKET_API_KEY. The commands marked
"no key" work without it. Output is JSON on stdout. Exit codes: 0 ok, 1 usage or network error, 2 the API refused the call.
"""
import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

VERSION = "1.0.0"
API = os.environ.get("WARFRAME_MARKET_API_URL", "https://warframe.digitalshopuy.com").rstrip("/")
KEY_ENV = "WARFRAME_MARKET_API_KEY"
KEY_PAGE = "https://warframe-app.digitalshopuy.com/developers"
LONGEST_WAIT = 60


class Refused(Exception):
    """The API answered with an error, or could not be reached (status None)."""

    def __init__(self, message, status=None):
        super().__init__(message)
        self.status = status


def request(method, path, query=None, body=None, may_wait=True):
    url = API + path + ("?" + urllib.parse.urlencode(query) if query else "")
    headers = {"Accept": "application/json", "User-Agent": "warframe-market-skill/" + VERSION}
    key = (os.environ.get(KEY_ENV) or "").strip()
    if key:
        headers["Authorization"] = "Bearer " + key
    data = None
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        headers["Content-Type"] = "application/json"
    call = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(call, timeout=60) as answer:
            return json.loads(answer.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        wait = error.headers.get("Retry-After") or ""
        if error.code == 429 and may_wait and wait.isdigit() and int(wait) <= LONGEST_WAIT:
            time.sleep(int(wait) + 1)
            return request(method, path, query, body, may_wait=False)
        try:
            message = json.loads(error.read().decode("utf-8"))["error"]["message"]
        except (ValueError, KeyError, TypeError):
            message = "HTTP %d" % error.code
        if error.code == 401:
            message += " This program reads it from %s." % KEY_ENV
        raise Refused(message, error.code)
    except (OSError, ValueError) as error:
        raise Refused("Could not read %s (%s). In a sandbox, allow outbound HTTPS to that host." % (urllib.parse.urlsplit(url).netloc, error))


def operations():
    found = {}
    for path, verbs in request("GET", "/v1/openapi.json")["paths"].items():
        for method, op in verbs.items():
            schema = op.get("requestBody", {}).get("content", {}).get("application/json", {}).get("schema", {})
            args = {p["name"]: dict(p["schema"], where=p["in"], required=p["required"], description=p["description"]) for p in op["parameters"]}
            args.update({name: dict(one, where="body") for name, one in schema.get("properties", {}).items()})
            found[op["operationId"]] = {"method": method.upper(), "path": path, "title": op["summary"], "description": op["description"], "open": {} in op["security"], "args": args}
    return found


def typed(name, kind, text):
    """JSON types for the body. The address takes text, and the API checks it."""
    try:
        if kind == "boolean":
            return {"true": True, "false": False}[text.lower()]
        return int(text) if kind == "integer" else float(text) if kind == "number" else text
    except (KeyError, ValueError):
        raise SystemExit("%s must be %s." % (name, "true or false" if kind == "boolean" else "a number"))


def run(name, op, pairs):
    path, query, body = op["path"], {}, {}
    for pair in pairs:
        key, sign, value = pair.partition("=")
        if not sign or key not in op["args"]:
            raise SystemExit('Unknown argument "%s". %s takes: %s.' % (pair, name, ", ".join(op["args"]) or "nothing"))
        arg = op["args"][key]
        if arg["where"] == "path":
            path = path.replace("{%s}" % key, urllib.parse.quote(value, safe=""))
        elif arg["where"] == "body":
            body[key] = typed(key, arg.get("type"), value)
        else:
            query[key] = value
    if "{" in path:
        raise SystemExit("%s needs %s=…" % (name, path[path.index("{") + 1:path.index("}")]))
    return request(op["method"], path, query, body if op["method"] == "PUT" else None)


def explain(name, op):
    lines = ["%s: %s%s" % (name, op["title"], " (no key)" if op["open"] else ""), op["description"], ""]
    for key, arg in op["args"].items():
        extra = [arg.get("type", "string")]
        if arg.get("required"):
            extra.append("required")
        if "enum" in arg:
            extra.append("one of " + ", ".join(map(str, arg["enum"])))
        if "default" in arg:
            extra.append("default %s" % json.dumps(arg["default"]))
        lines.append("  %s (%s): %s" % (key, "; ".join(extra), arg.get("description", "")))
    return "\n".join(lines)


def main():
    for stream in (sys.stdout, sys.stderr):  # Windows consoles default to cp1252
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--version", action="version", version=VERSION)
    parser.add_argument("--out", metavar="FILE", help="write the JSON to FILE instead of printing it")
    parser.add_argument("command", help="list, help, or a command of the list")
    parser.add_argument("arguments", nargs="*", metavar="name=value")
    options = parser.parse_args()
    try:
        ops = operations()
        if options.command == "list":
            print("\n".join("%-20s %s%s" % (name, op["title"], " (no key)" if op["open"] else "") for name, op in ops.items()))
            return 0
        name = options.arguments[0] if options.command == "help" and options.arguments else options.command
        if name not in ops:
            raise SystemExit('Unknown command "%s". Run: list' % name)
        if options.command == "help":
            print(explain(name, ops[name]))
            return 0
        text = json.dumps(run(name, ops[name], options.arguments), indent=2, ensure_ascii=False)
    except Refused as error:
        print(json.dumps({"error": str(error), "status": error.status}, ensure_ascii=False))
        return 2 if error.status else 1
    if options.out:
        with open(options.out, "w", encoding="utf-8") as file:
            file.write(text + "\n")
        print(json.dumps({"written": options.out}))
    else:
        print(text)
    return 0


if __name__ == "__main__":
    sys.exit(main())
