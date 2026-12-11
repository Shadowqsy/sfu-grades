import { createApp } from './app';

const port = Number(process.env.PORT) || 3001;
const dbPath = process.env.DB_PATH || './sfu-grades.db';

const { app, db } = createApp(dbPath);

const server = app.listen(port, () => {
  console.log(`SFU Grades API listening on http://localhost:${port}`);
});

function shutdown(): void {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
