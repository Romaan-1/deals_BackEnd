const db = require('../config/db');
const slugify = require('../utils/slugify');
const { str } = require('../utils/validate');

// Список категорій (публічний)
const getCategories = async (req, res) => {
    try {
        const result = await db.query('SELECT * FROM categories ORDER BY name ASC');
        res.json(result.rows);
    } catch (error) {
        console.error('❌ Помилка отримання категорій:', error.message);
        res.status(500).json({ error: 'Помилка отримання категорій' });
    }
};

// Створити категорію (лише адмін). Дубль за назвою/slug не створюється.
const createCategory = async (req, res) => {
    const name = str(req.body.name, 100);
    const icon = str(req.body.icon, 16) || '🏷️';
    const slug = slugify(name);

    if (!name || !slug) {
        return res.status(400).json({ error: 'Назва категорії обовʼязкова' });
    }

    try {
        const existing = await db.query(
            'SELECT * FROM categories WHERE slug = $1 OR LOWER(name) = LOWER($2)',
            [slug, name]
        );
        if (existing.rows.length > 0) {
            return res.status(409).json({ error: 'Така категорія вже існує', category: existing.rows[0] });
        }

        const result = await db.query(
            'INSERT INTO categories (name, icon, slug) VALUES ($1, $2, $3) RETURNING *',
            [name, icon, slug]
        );
        res.status(201).json(result.rows[0]);
    } catch (error) {
        console.error('❌ Помилка створення категорії:', error.message);
        res.status(500).json({ error: 'Помилка створення категорії' });
    }
};

module.exports = { getCategories, createCategory };
