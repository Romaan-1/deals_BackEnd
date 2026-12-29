// Тестове оточення: окрема база «<DB_NAME>_test» + окремий процес сервера.
// Робоча база, реальна пошта й ліміти запитів при цьому не зачіпаються.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { Pool } = require('pg');

const ROOT = path.resolve(__dirname, '../..');
require('dotenv').config({ path: path.join(ROOT, '.env'), quiet: true });

const TEST_DB = process.env.TEST_DB_NAME || `${process.env.DB_NAME || 'promo'}_test`;
if (!/^[\w-]+_test$/.test(TEST_DB)) {
    // Тести повністю стирають базу, тому приймаємо лише назву, яка явно закінчується на _test
    throw new Error(`Назва тестової бази має закінчуватися на "_test", а задано "${TEST_DB}"`);
}

const connection = (database) => ({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT) || 5432,
    user: process.env.DB_USER || 'postgres',
    password: String(process.env.DB_PASSWORD || ''),
    database
});

const readSql = (file) => fs.readFileSync(path.join(ROOT, 'db', file), 'utf8');

// Створює тестову базу, якщо її ще немає
const ensureDatabase = async () => {
    const pool = new Pool(connection('postgres'));
    try {
        const found = await pool.query('SELECT 1 FROM pg_database WHERE datname = $1', [TEST_DB]);
        if (found.rowCount === 0) await pool.query(`CREATE DATABASE "${TEST_DB}"`);
    } catch (error) {
        throw new Error(
            `Не вдалося підготувати тестову базу ${TEST_DB}: ${error.message || error.code}\n` +
            'Перевірте, що PostgreSQL запущено, а DB_HOST, DB_PORT, DB_USER і DB_PASSWORD у .env правильні.'
        );
    } finally {
        await pool.end();
    }
};

// Чиста база: таблиці + міграції + демо-дані
const resetDatabase = async () => {
    await ensureDatabase();
    const pool = new Pool(connection(TEST_DB));
    try {
        await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
        const migrations = fs.readdirSync(path.join(ROOT, 'db/migrations')).filter((f) => f.endsWith('.sql')).sort();
        for (const file of ['schema.sql', ...migrations.map((f) => `migrations/${f}`), 'seed.sql']) {
            await pool.query(readSql(file));
        }
    } finally {
        await pool.end();
    }
};

// Змінні оточення тестового сервера. Мають пріоритет над .env, бо dotenv не перезаписує вже задані.
const testEnv = (port, clientUrl) => ({
    ...process.env,
    PORT: String(port),
    CLIENT_URL: clientUrl,
    DATABASE_URL: '',
    DB_NAME: TEST_DB,
    JWT_SECRET: 'test-only-secret-test-only-secret-test-only',
    GOOGLE_CLIENT_ID: 'test-client-id.apps.googleusercontent.com',
    MAIL_PROVIDER: 'console', // листи лише в консоль, навіть якщо в .env є ключ Brevo
    BREVO_API_KEY: '',
    RESEND_API_KEY: '',
    // Тести ніколи не пишуть у справжнє сховище, навіть якщо в .env є ключі R2
    R2_ACCOUNT_ID: '',
    R2_BUCKET: '',
    R2_ACCESS_KEY_ID: '',
    R2_SECRET_ACCESS_KEY: '',
    R2_PUBLIC_URL: '',
    R2_ENDPOINT: '',
    RATE_LIMIT_PER_MIN: '100000',
    AUTH_LIMIT_PER_15MIN: '100000',
    EVENTS_LIMIT_PER_MIN: '100000'
});

// Запускає src/server.js окремим процесом і чекає, поки він відповість
const startServer = async ({ port, clientUrl = 'http://localhost:5173', env = {} }) => {
    let output = '';
    let exited = false;
    const child = spawn(process.execPath, ['src/server.js'], {
        cwd: ROOT,
        env: { ...testEnv(port, clientUrl), ...env },
        stdio: ['ignore', 'pipe', 'pipe']
    });
    child.stdout.on('data', (chunk) => { output += chunk; });
    child.stderr.on('data', (chunk) => { output += chunk; });
    child.on('exit', () => { exited = true; });

    const url = `http://localhost:${port}`;
    for (let i = 0; ; i++) {
        if (exited) throw new Error(`Тестовий сервер не запустився:\n${output}`);
        try {
            if ((await fetch(`${url}/api/health`)).ok) break;
        } catch { /* ще запускається */ }
        if (i > 100) {
            child.kill();
            throw new Error(`Тестовий сервер не відповідає на порту ${port}:\n${output}`);
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
    }

    return {
        url,
        api: `${url}/api`,
        output: () => output,
        stop: () => new Promise((resolve) => {
            if (exited) return resolve();
            child.once('exit', resolve);
            child.kill();
        })
    };
};

const query = async (sql, params) => {
    const pool = new Pool(connection(TEST_DB));
    try {
        return (await pool.query(sql, params)).rows;
    } finally {
        await pool.end();
    }
};

module.exports = { ROOT, TEST_DB, resetDatabase, startServer, query };