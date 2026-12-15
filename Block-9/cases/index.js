const { DEFS } = require('./defs');
const { runCase } = require('./lib');

function list() {
  return DEFS.map((d) => ({ id: d.id, title: d.title, rule: d.rule, expected: d.expected.slice() }));
}

async function run(id) {
  const def = DEFS.find((d) => d.id === id);
  if (!def) throw new Error(`Không có ca ${id}`);
  return runCase(def);
}

module.exports = { list, run };
