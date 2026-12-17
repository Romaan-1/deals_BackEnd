const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

const { Pool } = require('pg');

// Підтримуються два варіанти налаштування:
//  1) DATABASE_URL=postgres://user:pass@host:5432/db  (зручно для деплою на Render/Railway)
//  2) окремі DB_HOST / DB_PORT / DB_NAME / DB_USER / DB_PASSWORD  (локальна розробка)
const pool = process.env.DATABASE_URL
    ? new Pool({
        connectionString: process.env.DATABASE_URL,
        ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : undefined
    })
    : new Pool({
        host: process.env.DB_HOST || 'localhost',
        port: Number(process.env.DB_PORT) || 5432,
        database: process.env.DB_NAME,
        user: process.env.DB_USER,
        password: String(process.env.DB_PASSWORD || '')
    });

pool.on('error', (err) => {
    console.error('❌ Неочікувана помилка підключення до PostgreSQL:', err.message);
});

module.exports = pool;
