import { createApp } from './app.js';
import { config } from './config.js';
import { createDatabase } from './db.js';
import { closeLocalImageAnalyzer } from './engines/imageEngine.js';
import { shutdownServer } from './shutdown.js';

const database = createDatabase(config.DATABASE_PATH);
const app = createApp({ database });
const server = app.listen(config.PORT, () => {
  console.log(`ScamShield AI API listening on http://localhost:${config.PORT}`);
});

let shuttingDown = false;
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  Promise.all([
    shutdownServer(server, database),
    closeLocalImageAnalyzer(),
  ]).catch((error) => {
    console.error('The API server did not close cleanly:', error.message);
    process.exitCode = 1;
  });
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);