export function parseTransfer(text, math = globalThis.math) {
  const node = math.parse(text),
    names = new Set();
  node.traverse((n) => {
    if (n.isSymbolNode && !["s", "pi", "e"].includes(n.name)) {
      if (!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(n.name)) throw Error("Nom de paramètre invalide.");
      names.add(n.name);
    }
    if (
      !(
        n.isSymbolNode ||
        (n.isConstantNode && typeof n.value === "number" && Number.isFinite(n.value)) ||
        n.isParenthesisNode ||
        (n.isOperatorNode && ["+", "-", "*", "/", "^"].includes(n.op))
      )
    )
      throw Error("Utilisez une expression rationnelle en s.");
  });
  return {
    expression: node.toString({ implicit: "show" }),
    names: [...names],
    latex: node.toTex(),
  };
}
export function inputDefinition(signal) {
  const parsed = { tree: signal.equationTree, latex: signal.equationLatex },
    tree = parsed.tree;
  const standard =
    !signal.periodic?.enabled &&
    tree.kind === "function" &&
    tree.args.length === 1 &&
    tree.args[0].kind === "symbol" &&
    tree.args[0].name === "t";
  const kind =
    standard && ["step", "echelon", "u"].includes(tree.name)
      ? "step"
      : standard && tree.name === "dirac"
        ? "impulse"
        : "custom";
  return { ...parsed, kind };
}
