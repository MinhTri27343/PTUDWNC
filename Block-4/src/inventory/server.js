import { inventoryApp } from './app.js';
import { config } from '../shared/config.js';
inventoryApp.listen(config.inventoryPort, () => console.log(`Inventory listening on ${config.inventoryPort}`));
