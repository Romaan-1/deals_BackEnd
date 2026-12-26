// Тестовий бекенд для браузерних тестів фронтенду (npm run test:e2e у репозиторії фронтенду).
// Працює на окремій базі «<DB_NAME>_test» і порту 5055, тож не заважає звичайному npm run dev.
//
// Поруч слухає службовий порт 5056, яким користуються лише тести:
//   POST /reset — повернути базу до початкових демо-даних
//   GET  /mail  — листи, які сервер «надіслав» (у тестах вони лише в консолі)
const http = require('http');
const { TEST_DB, resetDatabase, startServer } = require('../test/helpers/testServer');

const PORT = Number(process.env.TEST_PORT) || 5055;
const CONTROL_PORT = PORT + 1;
const CLIENT_URL = process.env.TEST_CLIENT_URL || 'http://localhost:4174';

(async () => {
    await resetDatabase();
    const server = await startServer({ port: PORT, clientUrl: CLIENT_URL });

    http.createServer(async (req, res) => {
        const reply = (status, data) => {
            res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify(data));
        };
        try {
            if (req.method === 'POST' && req.url === '/reset') {
                await resetDatabase();
                return reply(200, { ok: true });
            }
            if (req.url === '/mail') {
                const log = server.output();
                return reply(200, {
                    subjects: [...log.matchAll(/^Тема: (.+)$/gm)].map((m) => m[1]),
                    resetLinks: log.match(/https?:\/\/\S+\/reset-password\/[0-9a-f]{64}/g) || []
                });
            }
            reply(404, { error: 'not found' });
        } catch (error) {
            reply(500, { error: error.message });
        }
    }).listen(CONTROL_PORT, '127.0.0.1', () => {
        console.log(`Тестовий бекенд: ${server.url} (база ${TEST_DB}, службовий порт ${CONTROL_PORT})`);
    });

    const shutdown = async () => {
        await server.stop();
        process.exit(0);
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
})().catch((error) => {
    console.error(`❌ ${error.message}`);
    process.exit(1);
});
