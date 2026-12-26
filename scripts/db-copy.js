// Копіює локальну базу (DB_* з .env) у хмарну (CLOUD_DATABASE_URL з .env), наприклад у Neon:
//   npm run db:copy
// Спершу створює в хмарі таблиці. Якщо там уже є дані — нічого не змінює і зупиняється.
//   node scripts/db-copy.js --replace — СТЕРТИ дані в хмарі й скопіювати локальну базу заново
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env'), quiet: true });
const { Pool } = require('pg');

const DB_DIR = path.resolve(__dirname, '../db');
// Порядок важливий: спершу таблиці, на які посилаються інші
const TABLES = ['users', 'categories', 'regions', 'places', 'promotions', 'favorites', 'reviews', 'promotion_events'];
const CHUNK = 200;

const q = (name) => `"${name}"`;

const columnsOf = async (client, table) => {
    const { rows } = await client.query(
        `SELECT column_name AS name, is_nullable = 'NO' AS required, column_default IS NOT NULL AS has_default
         FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position`,
        [table]
    );
    return rows;
};

const main = async () => {
    const replace = process.argv.includes('--replace');
    const target = process.env.CLOUD_DATABASE_URL;
    if (!target) {
        throw new Error('У .env немає CLOUD_DATABASE_URL — вставте туди рядок підключення з Neon');
    }

    const local = new Pool({
        host: process.env.DB_HOST || 'localhost',
        port: Number(process.env.DB_PORT) || 5432,
        database: process.env.DB_NAME,
        user: process.env.DB_USER,
        password: String(process.env.DB_PASSWORD || '')
    });
    const cloud = new Pool({ connectionString: target });
    const client = await cloud.connect().catch((err) => {
        throw new Error(`Не вдалося підключитися до хмарної бази: ${err.message}`);
    });

    try {
        const outdated = await local.query(
            `SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'promotions'
               AND column_name = 'end_date' AND data_type = 'timestamp without time zone'`
        );
        if (outdated.rowCount) throw new Error('Спершу оновіть локальну базу: npm run db:migrate');

        // Таблиці створюємо до транзакції: у міграціях є власні BEGIN/COMMIT, які завершили б нашу
        const migrations = fs.readdirSync(path.join(DB_DIR, 'migrations')).filter((f) => f.endsWith('.sql')).sort();
        for (const file of ['schema.sql', ...migrations.map((f) => path.join('migrations', f))]) {
            await client.query(fs.readFileSync(path.join(DB_DIR, file), 'utf8'));
        }

        await client.query('BEGIN'); // далі або копіюються всі дані, або жодні
        for (const table of replace ? [] : ['users', 'places', 'promotions']) {
            const { rows } = await client.query(`SELECT COUNT(*)::int AS n FROM ${q(table)}`);
            if (rows[0].n > 0) throw new Error(`У хмарній базі вже є дані (${table}: ${rows[0].n}).\nЩоб стерти їх і скопіювати локальну базу заново: node scripts/db-copy.js --replace`);
        }
        // Довідники могли з'явитися разом зі схемою — беремо їх з локальної бази
        await client.query(`TRUNCATE ${TABLES.map(q).join(', ')} RESTART IDENTITY CASCADE`);

        for (const table of TABLES) {
            const cloudColumns = await columnsOf(client, table);
            const localNames = (await columnsOf(local, table)).map((c) => c.name);
            const shared = cloudColumns.filter((c) => localNames.includes(c.name));
            const columns = shared.map((c) => c.name);
            if (columns.length === 0) {
                console.log(`➖ ${table}: у локальній базі немає такої таблиці`);
                continue;
            }
            // У старих записах бувають порожні поля, які в новій схемі обов'язкові (напр. start_date).
            // Для них беремо значення за замовчуванням зі схеми.
            const useDefault = new Set(shared.filter((c) => c.required && c.has_default).map((c) => c.name));
            const filled = {};
            const { rows } = await local.query(`SELECT ${columns.map(q).join(', ')} FROM ${q(table)}`);

            for (let i = 0; i < rows.length; i += CHUNK) {
                const params = [];
                const values = rows.slice(i, i + CHUNK).map((row) => {
                    const marks = columns.map((c) => {
                        if (row[c] === null && useDefault.has(c)) {
                            filled[c] = (filled[c] || 0) + 1;
                            // Порожнє «активна» локально означає, що акції в каталозі немає — так і лишаємо
                            return c === 'is_active' ? 'FALSE' : 'DEFAULT';
                        }
                        return `$${params.push(row[c])}`;
                    });
                    return `(${marks.join(', ')})`;
                });
                await client.query(`INSERT INTO ${q(table)} (${columns.map(q).join(', ')}) VALUES ${values.join(', ')}`, params);
            }

            // Лічильник id продовжує з найбільшого значення
            if (columns.includes('id')) {
                await client.query(
                    `SELECT setval(seq, GREATEST((SELECT MAX(id) FROM ${q(table)}), 1), (SELECT COUNT(*) > 0 FROM ${q(table)}))
                     FROM (SELECT pg_get_serial_sequence($1, 'id') AS seq) s WHERE seq IS NOT NULL`,
                    [table]
                );
            }
            const notes = Object.entries(filled).map(([c, n]) => `${c} — ${n}`).join(', ');
            console.log(`✅ ${table}: ${rows.length}${notes ? ` (порожні поля заповнено: ${notes})` : ''}`);
        }

        const uploads = await client.query(
            `SELECT (SELECT COUNT(*) FROM places WHERE logo_url LIKE '/uploads%' OR logo_url LIKE '%localhost%')::int
                  + (SELECT COUNT(*) FROM promotions WHERE image_url LIKE '/uploads%' OR image_url LIKE '%localhost%')::int AS n`
        );
        await client.query('COMMIT');
        console.log('🎉 Базу скопійовано');
        if (uploads.rows[0].n) {
            console.log(`⚠️  ${uploads.rows[0].n} фото завантажені з комп'ютера: у хмарі їх не видно, доки не перенесемо їх у сховище.`);
        }
    } catch (err) {
        await client.query('ROLLBACK').catch(() => { });
        // Підказка, в якій таблиці та рядку проблема
        // (err.detail не показуємо: там може бути весь рядок разом із хешем пароля)
        if (err.table) err.message += ` [${[err.table, err.column, err.constraint].filter(Boolean).join(' | ')}]`;
        err.message += '\nДані в хмарі не змінено.';
        throw err;
    } finally {
        client.release();
        await Promise.all([local.end(), cloud.end()]);
    }
};

main().catch((err) => {
    console.error('❌', err.message);
    process.exitCode = 1;
});
