// Measures history rendering with a DOM test double. Run with node benchmark.cjs.
const fs = require('node:fs');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');
class Node {
  constructor() { this.children = []; this.style = {}; this.dataset = {}; this.value = ''; this.classList = { add() {}, remove() {} }; }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  setAttribute() {}
  removeAttribute() {}
  addEventListener() {}
}
const nodes = new Map();
const get = id => { if (!nodes.has(id)) nodes.set(id, new Node()); return nodes.get(id); };
const document = { getElementById: get, createElement: () => new Node(), createElementNS: () => new Node(),
  createTextNode: () => new Node(), querySelectorAll: () => [], addEventListener() {} };
const context = vm.createContext({ document, localStorage: { getItem: () => null, length: 0 }, window: { addEventListener() {} },
  location: { hash: '' }, setInterval() {}, setTimeout() {}, clearTimeout() {}, Date, Math });
const source = fs.readFileSync(__dirname + '/app.js', 'utf8').replace('  render();\n  navigate();',
  '  globalThis.runBench = entries => { state.entries = entries; $("search").value = ""; $("type-filter").value = ""; renderHistory(); };\n  globalThis.runFilter = () => { $("search").value = "walking"; $("type-filter").value = "Walking"; renderHistory(); };\n  render();\n  navigate();');
vm.runInContext(fs.readFileSync(__dirname + '/store.js', 'utf8'), context);
vm.runInContext(source, context);
const today = new Date();
const date = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, '0'), String(today.getDate()).padStart(2, '0')].join('-');
const result = [1000, 10000, 20000].map(size => {
  const entries = Array.from({ length: size }, (_, i) => ({ id: String(i), date, type: 'Walking', duration: 20, energy: 3 }));
  const start = performance.now();
  context.runBench(entries);
  const elapsedMs = Math.round(performance.now() - start);
  const filterStart = performance.now();
  context.runFilter();
  return { entries: size, renderedRows: get('history-list').children.length, elapsedMs,
    searchAndTypeFilterMs: Math.round(performance.now() - filterStart), environment: 'Node VM DOM test double' };
});
module.exports = result;
if (require.main === module) console.log(JSON.stringify(result));
