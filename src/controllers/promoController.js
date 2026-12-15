const db = require('../config/db');
const pool = db;

// 1. Отримати всі регіони (міста)
const getRegions = async (req, res) => {
    try {
        const result = await pool.query('SELECT * FROM regions ORDER BY name ASC');
        res.json(result.rows);
    } catch (err) {
        console.error('Помилка getRegions:', err);
        res.status(500).json({ error: 'Помилка отримання міст' });
    }
};

// Додати нове місто
const createRegion = async (req, res) => {
    const { name } = req.body;
    if (!name || !name.trim()) {
        return res.status(400).json({ error: 'Введіть назву міста' });
    }
    try {
        const existing = await pool.query(
            'SELECT * FROM regions WHERE LOWER(name) = LOWER($1)',
            [name.trim()]
        );
        if (existing.rows.length > 0) {
            return res.json(existing.rows[0]);
        }
        const result = await pool.query(
            'INSERT INTO regions (name) VALUES ($1) RETURNING *',
            [name.trim()]
        );
        res.status(201).json(result.rows[0]);
    } catch (err) {
        console.error('Помилка createRegion:', err);
        res.status(500).json({ error: 'Помилка додавання міста' });
    }
};

// 2. Отримати всі категорії
const getCategories = async (req, res) => {
    try {
        const result = await pool.query('SELECT * FROM categories ORDER BY id ASC');
        res.json(result.rows);
    } catch (err) {
        console.error('Помилка getCategories:', err);
        res.status(500).json({ error: 'Помилка отримання категорій' });
    }
};

// 3. Отримати всі активні акції (з фільтрами та відсіканням прострочених за end_date)
const getPromotions = async (req, res) => {
    const { category_id, region_id, search } = req.query;
    let query = `
  SELECT 
    p.*,
    pl.name AS place_name,
    pl.address,
    pl.category_id,
    pl.region_id,
    r.name AS region_name
  FROM promotions p
  LEFT JOIN places pl ON p.place_id = pl.id
  LEFT JOIN regions r ON pl.region_id = r.id
  WHERE (p.end_date IS NULL OR p.end_date > NOW())
    AND pl.is_verified = true
`;

    try {
        // Гарантуємо наявність колонки end_date
        await pool.query('ALTER TABLE promotions ADD COLUMN IF NOT EXISTS end_date TIMESTAMP');

        let query = `
      SELECT 
        p.*,
        pl.name AS place_name,
        pl.address,
        pl.category_id,
        pl.region_id,
        r.name AS region_name
      FROM promotions p
      LEFT JOIN places pl ON p.place_id = pl.id
      LEFT JOIN regions r ON pl.region_id = r.id
      WHERE (p.end_date IS NULL OR p.end_date > NOW())
    `;
        const params = [];

        if (category_id) {
            params.push(Number(category_id));
            query += ` AND pl.category_id = $${params.length}`;
        }

        if (region_id) {
            params.push(Number(region_id));
            query += ` AND pl.region_id = $${params.length}`;
        }

        if (search && search.trim() !== '') {
            params.push(`%${search.trim()}%`);
            query += ` AND (
        p.title ILIKE $${params.length} OR 
        p.description ILIKE $${params.length} OR 
        pl.name ILIKE $${params.length}
      )`;
        }

        query += ' ORDER BY p.id DESC';

        const result = await pool.query(query, params);
        res.json(result.rows);
    } catch (err) {
        console.error('Помилка getPromotions:', err);
        res.status(500).json({ error: 'Помилка завантаження акцій' });
    }
};

// 4. Створити нову акцію (з підтримкою end_date)
const createPromotion = async (req, res) => {
    const { place_id, title, description, discount_value, image_url, link_url, end_date } = req.body;

    try {
        await pool.query('ALTER TABLE promotions ADD COLUMN IF NOT EXISTS end_date TIMESTAMP');

        const result = await pool.query(
            `INSERT INTO promotions (place_id, title, description, discount_value, image_url, link_url, end_date)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
            [
                Number(place_id),
                title,
                description || '',
                discount_value,
                image_url || '',
                link_url || null,
                end_date || null
            ]
        );

        res.status(201).json(result.rows[0]);
    } catch (err) {
        console.error('Помилка createPromotion:', err);
        res.status(500).json({ error: 'Помилка створення акції' });
    }
};

// 5. Видалити акцію
const deletePromotion = async (req, res) => {
    const { id } = req.params;
    try {
        await pool.query('DELETE FROM promotions WHERE id = $1', [Number(id)]);
        res.json({ message: 'Акцію успішно видалено' });
    } catch (err) {
        console.error('Помилка deletePromotion:', err);
        res.status(500).json({ error: 'Помилка видалення акції' });
    }
};

// 6. Популярні заклади
const getPopularPlaces = async (req, res) => {
    try {
        await pool.query('ALTER TABLE promotions ADD COLUMN IF NOT EXISTS end_date TIMESTAMP');

        const result = await pool.query(`
      SELECT 
        pl.*,
        COUNT(p.id) FILTER (WHERE p.end_date IS NULL OR p.end_date > NOW()) AS active_promos_count
      FROM places pl
      LEFT JOIN promotions p ON pl.id = p.place_id
      WHERE pl.is_verified = true
      GROUP BY pl.id
      ORDER BY pl.rating DESC NULLS LAST, pl.id DESC
      LIMIT 8
    `);
        res.json(result.rows);
    } catch (err) {
        console.error('Помилка getPopularPlaces:', err);
        res.status(500).json({ error: 'Помилка отримання популярних закладів' });
    }
};

// 7. Детальна інформація про заклад + його активні акції
const getPlaceById = async (req, res) => {
    const { id } = req.params;
    try {
        await pool.query('ALTER TABLE promotions ADD COLUMN IF NOT EXISTS end_date TIMESTAMP');

        const placeRes = await pool.query(
            `SELECT pl.*, r.name AS city 
       FROM places pl 
       LEFT JOIN regions r ON pl.region_id = r.id 
       WHERE pl.id = $1`,
            [Number(id)]
        );

        if (placeRes.rows.length === 0) {
            return res.status(404).json({ error: 'Заклад не знайдено' });
        }

        const promosRes = await pool.query(
            `SELECT * FROM promotions 
       WHERE place_id = $1 AND (end_date IS NULL OR end_date > NOW())
       ORDER BY id DESC`,
            [Number(id)]
        );

        res.json({
            place: placeRes.rows[0],
            promotions: promosRes.rows
        });
    } catch (err) {
        console.error('Помилка getPlaceById:', err);
        res.status(500).json({ error: 'Помилка завантаження сторінки закладу' });
    }
};

// 8. Заклади поточного мерчанта
const getMyPlaces = async (req, res) => {
    const userId = req.user.id || req.user.userId;
    try {
        const result = await pool.query(
            'SELECT * FROM places WHERE owner_id = $1 ORDER BY id DESC',
            [userId]
        );
        res.json(result.rows);
    } catch (err) {
        console.error('Помилка getMyPlaces:', err);
        res.status(500).json({ error: 'Помилка отримання ваших закладів' });
    }
};

// Створити заклад (з графіком роботи та контактами)
const createPlace = async (req, res) => {
    const { name, address, region_id, category_id, logo_url, working_hours, phone } = req.body;
    const ownerId = req.user.id || req.user.userId;

    try {
        await pool.query('ALTER TABLE places ADD COLUMN IF NOT EXISTS working_hours VARCHAR(120)');
        await pool.query('ALTER TABLE places ADD COLUMN IF NOT EXISTS phone VARCHAR(60)');

        const result = await pool.query(
            `INSERT INTO places (name, address, region_id, category_id, logo_url, working_hours, phone, owner_id, is_verified)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, false)
       RETURNING *`,
            [
                name,
                address,
                Number(region_id),
                Number(category_id),
                logo_url || '',
                working_hours || null,
                phone || null,
                ownerId
            ]
        );
        res.status(201).json(result.rows[0]);
    } catch (err) {
        console.error('Помилка createPlace:', err);
        res.status(500).json({ error: 'Помилка створення закладу' });
    }
};



// 10. Обране (Favorites)
const getFavorites = async (req, res) => {
    const userId = req.user.id || req.user.userId;
    try {
        const result = await pool.query(
            `SELECT p.*, f.promotion_id, pl.name AS place_name
       FROM favorites f
       JOIN promotions p ON f.promotion_id = p.id
       LEFT JOIN places pl ON p.place_id = pl.id
       WHERE f.user_id = $1 AND (p.end_date IS NULL OR p.end_date > NOW())
       ORDER BY f.id DESC`,
            [userId]
        );
        res.json(result.rows);
    } catch (err) {
        console.error('Помилка getFavorites:', err);
        res.status(500).json({ error: 'Помилка завантаження обраного' });
    }
};

const addFavorite = async (req, res) => {
    const userId = req.user.id || req.user.userId;
    const { promotion_id } = req.body;
    try {
        await pool.query(
            'INSERT INTO favorites (user_id, promotion_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
            [userId, Number(promotion_id)]
        );
        res.status(201).json({ message: 'Додано в обране' });
    } catch (err) {
        console.error('Помилка addFavorite:', err);
        res.status(500).json({ error: 'Помилка додавання в обране' });
    }
};

const removeFavorite = async (req, res) => {
    const userId = req.user.id || req.user.userId;
    const { promotion_id } = req.params;
    try {
        await pool.query(
            'DELETE FROM favorites WHERE user_id = $1 AND promotion_id = $2',
            [userId, Number(promotion_id)]
        );
        res.json({ message: 'Видалено з обраного' });
    } catch (err) {
        console.error('Помилка removeFavorite:', err);
        res.status(500).json({ error: 'Помилка видалення з обраного' });
    }
};

// 11. Відгуки про заклад (Reviews)
const getPlaceReviews = async (req, res) => {
    const { id } = req.params;
    try {
        const result = await pool.query(
            `SELECT r.*, u.full_name 
       FROM reviews r
       LEFT JOIN users u ON r.user_id = u.id
       WHERE r.place_id = $1
       ORDER BY r.created_at DESC`,
            [Number(id)]
        );
        res.json(result.rows);
    } catch (err) {
        console.error('Помилка getPlaceReviews:', err);
        res.status(500).json({ error: 'Помилка завантаження відгуків' });
    }
};

const addPlaceReview = async (req, res) => {
    const { id } = req.params;
    const { rating, comment } = req.body;
    const userId = req.user.id || req.user.userId;

    try {
        const result = await pool.query(
            `INSERT INTO reviews (place_id, user_id, rating, comment)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
            [Number(id), userId, Number(rating), comment]
        );

        await pool.query(
            `UPDATE places 
       SET rating = (SELECT COALESCE(ROUND(AVG(rating)::numeric, 1), 5.0) FROM reviews WHERE place_id = $1)
       WHERE id = $1`,
            [Number(id)]
        );

        res.status(201).json(result.rows[0]);
    } catch (err) {
        console.error('Помилка addPlaceReview:', err);
        res.status(500).json({ error: 'Помилка збереження відгуку' });
    }
};

const deleteReview = async (req, res) => {
    const { id } = req.params;
    try {
        const reviewRes = await pool.query('SELECT place_id FROM reviews WHERE id = $1', [Number(id)]);
        const placeId = reviewRes.rows[0]?.place_id;

        await pool.query('DELETE FROM reviews WHERE id = $1', [Number(id)]);

        if (placeId) {
            await pool.query(
                `UPDATE places 
         SET rating = (SELECT COALESCE(ROUND(AVG(rating)::numeric, 1), 4.8) FROM reviews WHERE place_id = $1)
         WHERE id = $1`,
                [placeId]
            );
        }

        res.json({ message: 'Відгук видалено' });
    } catch (err) {
        console.error('Помилка deleteReview:', err);
        res.status(500).json({ error: 'Помилка видалення відгуку' });
    }
};

// Оновити акцію
const updatePromotion = async (req, res) => {
    const { id } = req.params;
    const { place_id, title, description, discount_value, image_url, link_url, end_date } = req.body;

    try {
        await pool.query('ALTER TABLE promotions ADD COLUMN IF NOT EXISTS end_date TIMESTAMP');

        const result = await pool.query(
            `UPDATE promotions
       SET place_id = $1,
           title = $2,
           description = $3,
           discount_value = $4,
           image_url = $5,
           link_url = $6,
           end_date = $7
       WHERE id = $8
       RETURNING *`,
            [
                Number(place_id),
                title,
                description || '',
                discount_value,
                image_url || '',
                link_url || null,
                end_date || null,
                Number(id)
            ]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Акцію не знайдено' });
        }

        res.json(result.rows[0]);
    } catch (err) {
        console.error('Помилка updatePromotion:', err);
        res.status(500).json({ error: 'Помилка оновлення акції' });
    }
};

// Оновити дані закладу
const updatePlace = async (req, res) => {
    const { id } = req.params;
    const { name, address, region_id, category_id, logo_url, working_hours, phone } = req.body;
    const userId = req.user.id || req.user.userId;

    try {
        await pool.query('ALTER TABLE places ADD COLUMN IF NOT EXISTS working_hours VARCHAR(120)');
        await pool.query('ALTER TABLE places ADD COLUMN IF NOT EXISTS phone VARCHAR(60)');

        // Перевіряємо, чи заклад належить поточному мерчанту (або користувач — адмін)
        const check = await pool.query('SELECT owner_id FROM places WHERE id = $1', [Number(id)]);
        if (check.rows.length === 0) {
            return res.status(404).json({ error: 'Заклад не знайдено' });
        }
        if (req.user.role !== 'admin' && Number(check.rows[0].owner_id) !== Number(userId)) {
            return res.status(403).json({ error: 'Немає прав на редагування цього закладу' });
        }

        const result = await pool.query(
            `UPDATE places
       SET name = $1,
           address = $2,
           region_id = $3,
           category_id = $4,
           logo_url = $5,
           working_hours = $6,
           phone = $7
       WHERE id = $8
       RETURNING *`,
            [
                name,
                address,
                Number(region_id),
                Number(category_id),
                logo_url || '',
                working_hours || null,
                phone || null,
                Number(id)
            ]
        );

        res.json(result.rows[0]);
    } catch (err) {
        console.error('Помилка updatePlace:', err);
        res.status(500).json({ error: 'Помилка оновлення закладу' });
    }
};

module.exports = {
    getRegions,
    createRegion,
    getCategories,
    getPromotions,
    createPromotion,
    deletePromotion,
    getPopularPlaces,
    getPlaceById,
    getMyPlaces,
    createPlace,
    getFavorites,
    addFavorite,
    removeFavorite,
    getPlaceReviews,
    addPlaceReview,
    deleteReview,
    updatePromotion,
    updatePlace
};