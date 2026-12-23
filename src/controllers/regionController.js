const db = require('../config/db');
const slugify = require('../utils/slugify');
const { str } = require('../utils/validate');

// Назва міста: літери (укр/лат), пробіли, дефіс, апостроф; 2–60 символів
const CITY_NAME_RE = /^[A-Za-zА-Яа-яІіЇїЄєҐґ'’ʼ\s-]{2,60}$/;

// Пошук та отримання міст (публічний)
const getRegions = async (req, res) => {
    const search = str(req.query.search, 60);

    try {
        const result = search
            ? await db.query(
                'SELECT * FROM regions WHERE name ILIKE $1 ORDER BY name ASC LIMIT 15',
                [`%${search}%`]
            )
            : await db.query('SELECT * FROM regions ORDER BY name ASC LIMIT 50');
        res.json(result.rows);
    } catch (error) {
        console.error('❌ Помилка отримання міст:', error.message);
        res.status(500).json({ error: 'Помилка сервера' });
    }
};

// Додати місто. Доступно лише авторизованим користувачам (захист від спаму),
// назва перевіряється, а повторне додавання повертає вже існуюче місто.
const createRegion = async (req, res) => {
    const name = str(req.body.name, 60).replace(/\s+/g, ' ');

    if (!CITY_NAME_RE.test(name)) {
        return res.status(400).json({ error: 'Вкажіть коректну назву міста (лише літери, пробіл, дефіс)' });
    }

    // Перша літера кожного слова велика: «івано-франківськ» -> «Івано-Франківськ»
    const cityName = name
        .toLowerCase()
        .replace(/(^|[\s-])(\S)/g, (m, sep, ch) => sep + ch.toUpperCase());
    const citySlug = slugify(cityName);

    try {
        // Шукаємо і за назвою: у seed.sql slug інший («Коломия» — kolomyia), і без цього з'являвся дубль міста
        const existing = await db.query(
            'SELECT * FROM regions WHERE slug = $1 OR name ILIKE $2 ORDER BY id LIMIT 1',
            [citySlug, cityName]
        );
        if (existing.rows.length > 0) {
            return res.json(existing.rows[0]);
        }

        const result = await db.query(
            `INSERT INTO regions (name, slug) VALUES ($1, $2)
             ON CONFLICT (slug) DO UPDATE SET name = regions.name
             RETURNING *`,
            [cityName, citySlug]
        );
        res.status(201).json(result.rows[0]);
    } catch (error) {
        console.error('❌ Помилка додавання міста:', error.message);
        res.status(500).json({ error: 'Помилка сервера при додаванні міста' });
    }
};

module.exports = { getRegions, createRegion };