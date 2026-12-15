import { orderApp, ready } from './app.js';
import { config } from '../shared/config.js';
await ready;
orderApp.listen(config.orderPort, () => console.log(`Order API listening on ${config.orderPort}`));
