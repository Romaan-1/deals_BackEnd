// Запуск SQL-файлів через налаштування з .env (працює на Windows, Linux і на Render — psql не потрібен).
//   node scripts/db.js schema   — створити таблиці
//   node scripts/db.js seed     — тестові дані
//   node scripts/db.js migrate  — усі міграції з db/migrations по черзі (вони ідемпотентні)
//   node scripts/db.js reset    — schema + migrate + seed
const fs = require('fs');
const path = require('path');
const pool = require('../src/config/db');

const DB_DIR = path.resolve(__dirname, '../db');
const migrations = () =>
    fs.readdirSync(path.join(DB_DIR, 'migrations'))
        .filter((f) => f.endsWith('.sql'))
        .sort()
        .map((f) => path.join('migrations', f));

const PLANS = {
    schema: () => ['schema.sql'],
    seed: () => ['seed.sql'],
    migrate: migrations,
    reset: () => ['schema.sql', ...migrations(), 'seed.sql']
};

(async () => {
    const cmd = process.argv[2];
    if (!PLANS[cmd]) {
        console.log('Використання: node scripts/db.js <schema|seed|migrate|reset>');
        process.exit(1);
    }
    try {
        for (const file of PLANS[cmd]()) {
            const sql = fs.readFileSync(path.join(DB_DIR, file), 'utf8');
            await pool.query(sql);
            console.log(`✅ ${file}`);
        }
    } catch (err) {
        console.error('❌ Помилка SQL:', err.message);
        process.exitCode = 1;
    } finally {
        await pool.end();
    }
})();