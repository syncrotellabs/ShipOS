// Generate runtime validation from the actual persistent TypeScript record types.
import ts from 'typescript'
import fs from 'node:fs'
const source = fs.readFileSync(new URL('../src/ShipOSPage.tsx', import.meta.url), 'utf8')
const tree = ts.createSourceFile('ShipOSPage.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
const aliases = new Map()
const quartersTree = ts.createSourceFile('quarters.ts', fs.readFileSync(new URL('../src/quarters.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
const damageTree = ts.createSourceFile('damage.ts', fs.readFileSync(new URL('../src/damage.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
const covenantSource = fs.readFileSync(new URL('../src/covenant.ts', import.meta.url), 'utf8')
const surfaceSource = fs.readFileSync(new URL('../src/surface.ts', import.meta.url), 'utf8')
const surfaceTree = ts.createSourceFile('surface.ts', surfaceSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
const covenantTree = ts.createSourceFile('covenant.ts', covenantSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
const armadaTree = ts.createSourceFile('armada.ts', fs.readFileSync(new URL('../src/armada.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
for (const file of [tree, quartersTree, damageTree, covenantTree, armadaTree, surfaceTree]) for (const statement of file.statements) if (ts.isTypeAliasDeclaration(statement)) aliases.set(statement.name.text, statement.type)
function schema(node, depth = 0) {
  if (!node || depth > 20) throw Error('Cannot resolve persistent state type.')
  if (node.kind === ts.SyntaxKind.StringKeyword) return { type: 'string' }
  if (node.kind === ts.SyntaxKind.NumberKeyword) return { type: 'number' }
  if (node.kind === ts.SyntaxKind.BooleanKeyword) return { type: 'boolean' }
  if (ts.isLiteralTypeNode(node)) return { literal: node.literal.kind === ts.SyntaxKind.NullKeyword ? null : node.literal.kind === ts.SyntaxKind.TrueKeyword ? true : node.literal.kind === ts.SyntaxKind.FalseKeyword ? false : ts.isNumericLiteral(node.literal) ? Number(node.literal.text) : node.literal.text }
  if (ts.isArrayTypeNode(node)) return { type: 'array', item: schema(node.elementType, depth + 1) }
  if (ts.isUnionTypeNode(node)) return { any: node.types.map(type => schema(type, depth + 1)) }
  if (ts.isIntersectionTypeNode(node)) return { all: node.types.map(type => schema(type, depth + 1)) }
  if (ts.isTypeReferenceNode(node)) {
    const name = node.typeName.getText()
    if (name === 'Record') return { type: 'map', item: schema(node.typeArguments[1], depth + 1) }
    if (name === 'Array') return { type: 'array', item: schema(node.typeArguments[0], depth + 1) }
    if (name === 'Partial') return { ...schema(node.typeArguments[0], depth + 1), partial: true }
    if (name === 'Exclude') return schema(node.typeArguments[0], depth + 1)
    return schema(aliases.get(name), depth + 1)
  }
  if (ts.isTypeLiteralNode(node)) return { type: 'object', fields: Object.fromEntries(node.members.filter(ts.isPropertySignature).map(member => [member.name.getText().replace(/^['"]|['"]$/g, ''), { ...schema(member.type, depth + 1), optional: Boolean(member.questionToken) }])) }
  if (ts.isParenthesizedTypeNode(node)) return schema(node.type, depth + 1)
  throw Error('Unsupported persistent type: ' + node.getText(tree))
}
const state = {}
function walk(node) {
  if (ts.isCallExpression(node) && node.expression.getText(tree) === 'usePersistentState' && ts.isStringLiteral(node.arguments[0])) state[node.arguments[0].text] = schema(node.typeArguments?.[0])
  ts.forEachChild(node, walk)
}
walk(tree)
state['shipos-mission'] = { type: 'object', fields: { title: { type: 'string' }, goal: { type: 'string' }, startedAt: { type: 'string' } } }
fs.writeFileSync(new URL('../runtime/state-schema.json', import.meta.url), JSON.stringify(state, null, 2) + '\n')
// Ship the same semantic rules to both servers without depending on source TS at runtime.
fs.writeFileSync(new URL('../runtime/covenant-domain.mjs', import.meta.url), '// Generated from src/covenant.ts by pnpm schema. Do not edit.\n' + ts.transpileModule(covenantSource, { compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext } }).outputText)
fs.writeFileSync(new URL('../runtime/surface-domain.mjs', import.meta.url), '// Generated from src/surface.ts by pnpm schema. Do not edit.\n' + ts.transpileModule(surfaceSource, { compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext } }).outputText)
console.log(`Generated ${Object.keys(state).length} state schemas.`)
