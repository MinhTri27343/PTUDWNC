const { openSender, openReceiver } = require('./server/db');
const control = require('./server/control');

openSender().close();
openReceiver().close();
const server = control.startControl();
server.on('listening', () => {
  for (const s of control.SERVICES) control.startSvc(s.name);
  console.log('Ops: http://127.0.0.1:4000/ops  Customer: http://127.0.0.1:4000/');
});
server.on('error', (e) => { console.error('control error:', e.message); process.exit(1); });

function shutdown() { control.killAll(); setTimeout(() => process.exit(0), 200); }
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('exit', () => control.killAll());
