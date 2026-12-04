import fs from "fs";
import path from "path";
import vm from "vm";
import ts from "typescript";

// Run the actual shutdown/interruptible-sleep code without starting Mongo or
// market requests. An unresolved request models the production shutdown hang.
function loadShutdown() {
  const source = fs.readFileSync(path.join(__dirname, "sync_prices.ts"), "utf8");
  const ast = ts.createSourceFile("sync_prices.ts", source, ts.ScriptTarget.Latest, true);
  const names = ["SHUTDOWN_GRACE_MS", "running", "wakers", "nap", "stop"];
  const selected = names.map(name => {
    const node = ast.statements.find(node => ts.isFunctionDeclaration(node)
      ? node.name?.text === name
      : ts.isVariableStatement(node) && node.declarationList.declarations.some(d => d.name.getText(ast) === name));
    if (!node) throw new Error(`Missing actual declaration ${name}`);
    return node.getText(ast);
  }).join("\n");
  const exit = jest.fn();
  const context: any = { setTimeout, clearTimeout, process: { exit }, log: jest.fn(), exports: {} };
  vm.runInNewContext(ts.transpileModule(selected + "\nexports.api = { stop, nap, running: () => running, sleeping: () => wakers.size };", {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText, context);
  return { ...context.exports.api, exit };
}

describe("price sync shutdown", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => { jest.clearAllTimers(); jest.useRealTimers(); });

  it("bounds a planned restart even while an in-flight request never settles", async () => {
    const api = loadShutdown();
    let drained = false;
    Promise.all([new Promise(() => {}), api.nap(1_800_000)]).then(() => { drained = true; });
    api.stop("planned restart after 360 min");
    expect(api.running()).toBe(false);
    expect(api.sleeping()).toBe(0);
    await jest.advanceTimersByTimeAsync(29_999);
    expect(api.exit).not.toHaveBeenCalled();
    expect(drained).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    expect(api.exit).toHaveBeenCalledTimes(1);
    expect(api.exit).toHaveBeenCalledWith(1);
  });

  it("wakes idle loops immediately and repeated stop signals cannot extend the deadline", async () => {
    const api = loadShutdown();
    const awake = jest.fn();
    api.nap(1_800_000).then(awake);
    api.stop("SIGTERM");
    await Promise.resolve();
    expect(awake).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(20_000);
    api.stop("SIGINT");
    await jest.advanceTimersByTimeAsync(10_000);
    expect(api.exit).toHaveBeenCalledTimes(1);
  });
});
