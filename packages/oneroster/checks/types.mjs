import assert from "node:assert/strict";
import ts from "typescript";

for (const browser of [false, true]) {
  const program = ts.createProgram(["checks/consumer.mts", ...(browser ? [] : ["checks/consumer.cts"])], {
    module: ts.ModuleKind.NodeNext,
    customConditions: browser ? ["browser"] : [],
    strict: true,
    noEmit: true,
    types: [],
  });
  const errors = ts.getPreEmitDiagnostics(program);
  assert.equal(
    errors.length,
    0,
    errors.map((e) => ts.flattenDiagnosticMessageText(e.messageText, "\n")).join("\n"),
  );
  const checker = program.getTypeChecker();
  for (const name of browser ? ["browser.d.ts"] : ["index.d.ts", "index.d.cts"]) {
    const file = program.getSourceFile("dist/" + name);
    const symbols = checker.getExportsOfModule(checker.getSymbolAtLocation(file));
    const exports = symbols.map((s) => (s.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(s) : s));
    for (const symbol of exports) {
      assert.ok(symbol.getDocumentationComment(checker).length, name + " missing JSDoc for " + symbol.name);
    }
    const values = exports.filter((s) => s.flags & ts.SymbolFlags.Value);
    assert.deepEqual(values.map((s) => s.name).sort(), ["createOneRoster"]);
    const factory = values.find((s) => s.name === "createOneRoster");
    const binding = checker.getTypeOfSymbol(factory).getCallSignatures()[0].getReturnType();
    for (const fn of [...values, ...binding.getProperties()]) {
      for (const signature of checker.getTypeOfSymbol(fn).getCallSignatures()) {
        const label = name + " " + checker.signatureToString(signature);
        assert.ok(signature.getDocumentationComment(checker).length, label + " missing JSDoc");
        assert.ok(signature.getJsDocTags().some(tag => tag.name === "returns"), label + " missing @returns");
        for (const param of signature.parameters) {
          assert.ok(param.getDocumentationComment(checker).length, label + " missing @param " + param.name);
        }
      }
    }
  }
}
