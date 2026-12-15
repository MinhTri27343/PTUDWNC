const { list, run } = require('./index');
const { controlUp } = require('./lib');

(async () => {
  if (!(await controlUp())) {
    console.error('Chạy `node start.js` trước');
    process.exit(2);
  }
  const ids = process.argv.slice(2);
  const all = list().map((c) => c.id);
  const todo = ids.length ? ids : all;
  const rows = [];
  for (const id of todo) {
    if (!all.includes(id)) { rows.push({ id, title: '(không tồn tại)', pass: false }); continue; }
    process.stdout.write(`... ${id}\n`);
    const r = await run(id);
    rows.push(r);
    for (const s of r.steps) console.log(`   ${s.pass ? '✓' : '✗'} ${s.expected}\n       -> ${s.observed}`);
  }
  console.log('\nID    KẾT QUẢ  TIÊU ĐỀ');
  for (const r of rows) console.log(`${r.id.padEnd(5)} ${r.pass ? 'PASS    ' : 'FAIL    '} ${r.title}`);
  process.exit(rows.some((r) => !r.pass) ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
