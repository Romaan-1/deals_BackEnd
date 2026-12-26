// Копіює локальну базу (DB_* з .env) у хмарну (CLOUD_DATABASE_URL з .env), наприклад у Neon:
//   npm run db:copy
// Спершу створює в хмарі таблиці. Якщо там уже є дані — нічого не змінює і зупиняється.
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
        `SELECT column_name FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position`,
        [table]
    );
    return rows.map((r) => r.column_name);
};

const main = async () => {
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

        await client.query('BEGIN'); // або копіюється все, або нічого
        const migrations = fs.readdirSync(path.join(DB_DIR, 'migrations')).filter((f) => f.endsWith('.sql')).sort();
        for (const file of ['schema.sql', ...migrations.map((f) => path.join('migrations', f))]) {
            await client.query(fs.readFileSync(path.join(DB_DIR, file), 'utf8'));
        }

        for (const table of ['users', 'places', 'promotions']) {
            const { rows } = await client.query(`SELECT COUNT(*)::int AS n FROM ${q(table)}`);
            if (rows[0].n > 0) throw new Error(`У хмарній базі вже є дані (${table}: ${rows[0].n}). Нічого не змінено.`);
        }
        // Довідники могли з'явитися разом зі схемою — беремо їх з локальної бази
        await client.query(`TRUNCATE ${TABLES.map(q).join(', ')} RESTART IDENTITY CASCADE`);

        for (const table of TABLES) {
            const cloudColumns = await columnsOf(client, table);
            const columns = (await columnsOf(local, table)).filter((c) => cloudColumns.includes(c));
            const { rows } = await local.query(`SELECT ${columns.map(q).join(', ')} FROM ${q(table)}`);

            for (let i = 0; i < rows.length; i += CHUNK) {
                const params = [];
                const values = rows.slice(i, i + CHUNK).map((row) => {
                    const marks = columns.map((c) => `$${params.push(row[c])}`);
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
            console.log(`✅ ${table}: ${rows.length}`);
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
