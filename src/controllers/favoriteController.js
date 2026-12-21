const db = require('../config/db');
const { toId } = require('../utils/validate');
const { recordFavoriteEvent } = require('./analyticsController');

// ➕ Додати акцію в обране (лише видиму в каталозі)
const addFavorite = async (req, res) => {
    const promotionId = toId(req.body.promotion_id);
    if (!promotionId) {
        return res.status(400).json({ error: 'Вкажіть promotion_id' });
    }

    try {
        const promoCheck = await db.query(
            `SELECT pr.id FROM promotions pr
             JOIN places pl ON pl.id = pr.place_id
             WHERE pr.id = $1 AND pl.is_verified = TRUE AND pr.is_hidden = FALSE`,
            [promotionId]
        );
        if (promoCheck.rows.length === 0) {
            return res.status(404).json({ error: 'Акцію не знайдено' });
        }

        const newFav = await db.query(
            `INSERT INTO favorites (user_id, promotion_id)
             VALUES ($1, $2)
             ON CONFLICT (user_id, promotion_id) DO NOTHING
             RETURNING *`,
            [req.user.id, promotionId]
        );

        if (newFav.rows.length === 0) {
            return res.status(200).json({ message: 'Ця акція вже в обраному' });
        }
        recordFavoriteEvent(req.user, promotionId); // аналітика для закладу (без очікування)
        res.status(201).json({ message: 'Додано в обране', favorite: newFav.rows[0] });
    } catch (error) {
        console.error('❌ Помилка додавання в обране:', error.message);
        res.status(500).json({ error: 'Помилка сервера' });
    }
};

// ➖ Видалити з обраного
const removeFavorite = async (req, res) => {
    const promotionId = toId(req.params.promotion_id);
    if (!promotionId) return res.status(404).json({ error: 'Запис в обраному не знайдено' });

    try {
        const result = await db.query(
            'DELETE FROM favorites WHERE user_id = $1 AND promotion_id = $2 RETURNING id',
            [req.user.id, promotionId]
        );
        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Запис в обраному не знайдено' });
        }
        res.json({ message: 'Видалено з обраного' });
    } catch (error) {
        console.error('❌ Помилка видалення з обраного:', error.message);
        res.status(500).json({ error: 'Помилка сервера' });
    }
};

// 📋 Моє обране: повні дані акції + is_expired, щоб фронтенд міг позначити завершені
const getMyFavorites = async (req, res) => {
    try {
        const result = await db.query(
            `SELECT
               pr.*,
               f.id          AS favorite_id,
               f.created_at  AS added_at,
               pr.id         AS promotion_id,
               pl.name       AS place_name,
               pl.address,
               r.name        AS region_name,
               c.name        AS category_name,
               (pr.is_active = FALSE OR pr.is_hidden = TRUE OR (pr.end_date IS NOT NULL AND pr.end_date <= NOW())) AS is_expired
             FROM favorites f
             JOIN promotions pr ON pr.id = f.promotion_id
             JOIN places pl ON pl.id = pr.place_id
             LEFT JOIN regions r ON r.id = pl.region_id
             LEFT JOIN categories c ON c.id = pl.category_id
             WHERE f.user_id = $1 AND pl.is_verified = TRUE
             ORDER BY is_expired ASC, f.id DESC`,
            [req.user.id]
        );
        res.json(result.rows.map(({ hidden_reason, is_hidden, ...row }) => row));
    } catch (error) {
        console.error('❌ Помилка отримання обраного:', error.message);
        res.status(500).json({ error: 'Помилка сервера' });
    }
};

module.exports = { addFavorite, removeFavorite, getMyFavorites };