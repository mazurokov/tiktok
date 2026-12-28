import { createApp } from './app.js';
import { loadConfig } from './config.js';

let config;
try {
  config = loadConfig();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

createApp(config).listen(config.port, err => {
  if (err) {
    console.error(`Не вдалося запустити сервер: ${err.message}`);
    process.exit(1);
  }
  console.log(`Сервер: http://localhost:${config.port}/`);
});
