const crypto = require('crypto');
const db = require('../config/db');
const { removeUnusedUploads } = require('../utils/uploads');
const slugify = require('../utils/slugify');
const { checkPlaceAccess } = require('../utils/ownership');
const { toId, str, isSafeImageValue } = require('../utils/validate');

// Акція вважається активною, якщо вона не вимкнена і ще не закінчилась
const ACTIVE_PROMO_SQL = `pr.is_active = TRUE AND pr.is_hidden = FALSE AND (pr.end_date IS NULL OR pr.end_date > NOW())`;

// Перевірка та нормалізація полів форми закладу
const readPlaceForm = (body) => {
    const data = {
        name: str(body.name, 150),
        address: str(body.address, 255),
        category_id: toId(body.category_id),
        region_id: toId(body.region_id),
        logo_url: str(body.logo_url, 2000) || '🏬',
        working_hours: str(body.working_hours, 120) || null,
        phone: str(body.phone, 60) || null
    };

    if (!data.name || !data.address || !data.category_id || !data.region_id) {
        return { error: 'Заповніть назву, адресу, категорію та місто' };
    }
    if (!isSafeImageValue(data.logo_url)) {
        return { error: 'Логотип має бути посиланням http(s), завантаженим файлом або емодзі' };
    }
    if (data.phone && !/^[+\d\s()-]{5,30}$/.test(data.phone)) {
        return { error: 'Некоректний номер телефону' };
    }
    return { data };
};

const uniquePlaceSlug = (name) =>
    `${slugify(name) || 'place'}-${crypto.randomBytes(3).toString('hex')}`;

// Перевіряємо, що місто й категорія існують (щоб не ловити помилку зовнішнього ключа)
const refsExist = async (categoryId, regionId) => {
    const r = await db.query(
        `SELECT
           EXISTS (SELECT 1 FROM categories WHERE id = $1) AS category_ok,
           EXISTS (SELECT 1 FROM regions WHERE id = $2) AS region_ok`,
        [categoryId, regionId]
    );
    return r.rows[0].category_ok && r.rows[0].region_ok;
};

// 🏬 1. Створення закладу — потрапляє на модерацію
const createPlace = async (req, res) => {
    const { data, error } = readPlaceForm(req.body);
    if (error) return res.status(400).json({ error });

    try {
        if (!(await refsExist(data.category_id, data.region_id))) {
            return res.status(400).json({ error: 'Обрана категорія або місто не існує' });
        }

        const result = await db.query(
            `INSERT INTO places
               (name, slug, address, category_id, region_id, merchant_id, logo_url, working_hours, phone, is_verified)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, FALSE)
             RETURNING *`,
            [
                data.name, uniquePlaceSlug(data.name), data.address, data.category_id, data.region_id,
                req.user.id, data.logo_url, data.working_hours, data.phone
            ]
        );

        res.status(201).json({
            ...result.rows[0],
            message: 'Заклад створено і надіслано на перевірку адміністратору'
        });
    } catch (error) {
        console.error('❌ Помилка створення закладу:', error.message);
        res.status(500).json({ error: 'Помилка сервера при створенні закладу' });
    }
};

// ✏️ 2. Редагування закладу — лише власник або адмін
const updatePlace = async (req, res) => {
    const placeId = toId(req.params.id);
    if (!placeId) return res.status(400).json({ error: 'Некоректний id закладу' });

    const { data, error } = readPlaceForm(req.body);
    if (error) return res.status(400).json({ error });

    try {
        const access = await checkPlaceAccess(req.user, placeId);
        if (access.error) return res.status(access.status).json({ error: access.error });

        if (!(await refsExist(data.category_id, data.region_id))) {
            return res.status(400).json({ error: 'Обрана категорія або місто не існує' });
        }

        const result = await db.query(
            `UPDATE places
             SET name = $1, address = $2, category_id = $3, region_id = $4,
                 logo_url = $5, working_hours = $6, phone = $7,
                 rejection_reason = NULL -- після виправлень відхилений заклад знову йде на модерацію
             WHERE id = $8
             RETURNING *`,
            [data.name, data.address, data.category_id, data.region_id,
            data.logo_url, data.working_hours, data.phone, placeId]
        );

        res.json(result.rows[0]);
    } catch (error) {
        console.error('❌ Помилка оновлення закладу:', error.message);
        res.status(500).json({ error: 'Помилка сервера при оновленні закладу' });
    }
};

// 🔥 3. Популярні заклади для головної
const getPopularPlaces = async (req, res) => {
    const regionId = toId(req.query.region_id);
    try {
        const params = [];
        let where = 'WHERE p.is_verified = TRUE';
        if (regionId) {
            params.push(regionId);
            where += ` AND p.region_id = $${params.length}`;
        }

        const result = await db.query(
            `SELECT
               p.*,
               c.name AS category_name,
               r.name AS region_name,
               (SELECT COUNT(*)::int FROM promotions pr WHERE pr.place_id = p.id AND ${ACTIVE_PROMO_SQL}) AS active_promos_count,
               (SELECT COUNT(*)::int FROM reviews rv WHERE rv.place_id = p.id) AS reviews_count
             FROM places p
             LEFT JOIN categories c ON c.id = p.category_id
             LEFT JOIN regions r ON r.id = p.region_id
             ${where}
             ORDER BY active_promos_count DESC, p.rating DESC NULLS LAST, p.id DESC
             LIMIT 10`,
            params
        );
        res.json(result.rows);
    } catch (error) {
        console.error('❌ Помилка завантаження популярних закладів:', error.message);
        res.status(500).json({ error: 'Помилка сервера' });
    }
};

// 📌 4. Сторінка закладу { place, promotions }
// Неперевірений заклад бачать лише власник та адмін.
const getPlaceById = async (req, res) => {
    const placeId = toId(req.params.id);
    if (!placeId) return res.status(404).json({ error: 'Заклад не знайдено' });

    try {
        const placeResult = await db.query(
            `SELECT p.*, r.name AS region_name, c.name AS category_name,
                    (SELECT COUNT(*)::int FROM reviews rv WHERE rv.place_id = p.id) AS reviews_count
             FROM places p
             LEFT JOIN regions r ON p.region_id = r.id
             LEFT JOIN categories c ON p.category_id = c.id
             WHERE p.id = $1`,
            [placeId]
        );
        const place = placeResult.rows[0];

        const isOwner = req.user && Number(req.user.id) === Number(place?.merchant_id);
        const isAdmin = req.user && req.user.role === 'admin';
        if (!place || (!place.is_verified && !isOwner && !isAdmin)) {
            return res.status(404).json({ error: 'Заклад не знайдено' });
        }

        const promosResult = await db.query(
            `SELECT pr.* FROM promotions pr
             WHERE pr.place_id = $1 AND ${ACTIVE_PROMO_SQL}
             ORDER BY pr.id DESC`,
            [placeId]
        );

        res.json({ place, promotions: promosResult.rows });
    } catch (error) {
        console.error('❌ Помилка отримання закладу:', error.message);
        res.status(500).json({ error: 'Помилка сервера' });
    }
};

// 💼 5. Мої заклади (кабінет мерчанта). Адмін бачить усі.
const getMyPlaces = async (req, res) => {
    try {
        const isAdmin = req.user.role === 'admin';
        const result = await db.query(
            `SELECT p.*, c.name AS category_name, r.name AS region_name,
                    (SELECT COUNT(*)::int FROM reviews rv WHERE rv.place_id = p.id) AS reviews_count
             FROM places p
             LEFT JOIN categories c ON c.id = p.category_id
             LEFT JOIN regions r ON r.id = p.region_id
             ${isAdmin ? '' : 'WHERE p.merchant_id = $1'}
             ORDER BY p.id DESC`,
            isAdmin ? [] : [req.user.id]
        );
        res.json(result.rows);
    } catch (error) {
        console.error('❌ Помилка завантаження моїх закладів:', error.message);
        res.status(500).json({ error: 'Помилка сервера' });
    }
};

// Перерахунок рейтингу: NULL, якщо відгуків не лишилось (замість вигаданих 4.5)
const recalcRating = async (placeId) => {
    const avgRes = await db.query(
        'SELECT ROUND(AVG(rating)::numeric, 1) AS avg_rating FROM reviews WHERE place_id = $1',
        [placeId]
    );
    const newRating = avgRes.rows[0].avg_rating; // null, якщо відгуків немає
    await db.query('UPDATE places SET rating = $1 WHERE id = $2', [newRating, placeId]);
    return newRating === null ? null : Number(newRating);
};

// ⭐️ 6. Додати або оновити свій відгук
const addReview = async (req, res) => {
    const placeId = toId(req.params.id);
    const rating = Number(req.body.rating);
    const comment = str(req.body.comment, 2000);

    if (!placeId) return res.status(404).json({ error: 'Заклад не знайдено' });
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        return res.status(400).json({ error: 'Оцінка має бути від 1 до 5 зірок' });
    }

    try {
        const placeRes = await db.query('SELECT merchant_id, is_verified FROM places WHERE id = $1', [placeId]);
        const place = placeRes.rows[0];
        if (!place || !place.is_verified) {
            return res.status(404).json({ error: 'Заклад не знайдено' });
        }
        if (Number(place.merchant_id) === Number(req.user.id)) {
            return res.status(403).json({ error: 'Не можна залишати відгук на власний заклад' });
        }

        await db.query(
            `INSERT INTO reviews (place_id, user_id, rating, comment)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (place_id, user_id)
             DO UPDATE SET rating = EXCLUDED.rating, comment = EXCLUDED.comment, created_at = NOW()`,
            [placeId, req.user.id, rating, comment]
        );

        const newRating = await recalcRating(placeId);
        res.json({ message: 'Дякуємо за ваш відгук!', newRating });
    } catch (error) {
        console.error('❌ Помилка збереження відгуку:', error.message);
        res.status(500).json({ error: 'Помилка сервера при збереженні відгуку' });
    }
};

// 💬 7. Відгуки закладу
const getPlaceReviews = async (req, res) => {
    const placeId = toId(req.params.id);
    if (!placeId) return res.json([]);

    try {
        const result = await db.query(
            `SELECT r.id, r.place_id, r.user_id, r.rating, r.comment, r.created_at, u.full_name
             FROM reviews r
             JOIN users u ON r.user_id = u.id
             WHERE r.place_id = $1
             ORDER BY r.created_at DESC`,
            [placeId]
        );
        res.json(result.rows);
    } catch (error) {
        console.error('❌ Помилка завантаження відгуків:', error.message);
        res.status(500).json({ error: 'Помилка сервера при отриманні відгуків' });
    }
};

// 🗑️ 8. Видалити відгук: свій — будь-хто, будь-який — адмін
const deleteReview = async (req, res) => {
    const reviewId = toId(req.params.reviewId);
    if (!reviewId) return res.status(404).json({ error: 'Відгук не знайдено' });

    try {
        const reviewRes = await db.query('SELECT * FROM reviews WHERE id = $1', [reviewId]);
        const review = reviewRes.rows[0];
        if (!review) return res.status(404).json({ error: 'Відгук не знайдено' });

        if (req.user.role !== 'admin' && Number(review.user_id) !== Number(req.user.id)) {
            return res.status(403).json({ error: 'Ви можете видаляти лише власні відгуки' });
        }

        await db.query('DELETE FROM reviews WHERE id = $1', [reviewId]);
        const newRating = await recalcRating(review.place_id);

        res.json({ message: 'Відгук видалено', newRating });
    } catch (error) {
        console.error('❌ Помилка видалення відгуку:', error.message);
        res.status(500).json({ error: 'Помилка сервера при видаленні відгуку' });
    }
};

// 🗑 Видалити заклад (власник або адмін).
// Разом із ним видаляються його акції, відгуки, записи в обраному й статистика (ON DELETE CASCADE).
const deletePlace = async (req, res) => {
    const placeId = toId(req.params.id);
    if (!placeId) return res.status(404).json({ error: 'Заклад не знайдено' });

    try {
        const access = await checkPlaceAccess(req.user, placeId);
        if (access.error) return res.status(access.status).json({ error: access.error });

        const counts = await db.query(
            `SELECT (SELECT COUNT(*) FROM promotions WHERE place_id = $1)::int AS promotions,
                    (SELECT COUNT(*) FROM reviews WHERE place_id = $1)::int AS reviews,
                    (SELECT COUNT(*) FROM favorites f JOIN promotions pr ON pr.id = f.promotion_id WHERE pr.place_id = $1)::int AS favorites`,
            [placeId]
        );
        const images = await db.query('SELECT image_url FROM promotions WHERE place_id = $1', [placeId]);

        await db.query('DELETE FROM places WHERE id = $1', [placeId]);
        await removeUnusedUploads([access.place.logo_url, ...images.rows.map((r) => r.image_url)]);

        res.json({
            message: `Заклад «${access.place.name}» видалено`,
            deleted: { place: access.place.id, ...counts.rows[0] }
        });
    } catch (error) {
        console.error('❌ Помилка deletePlace:', error.message);
        res.status(500).json({ error: 'Помилка видалення закладу' });
    }
};

module.exports = {
    deletePlace,
    createPlace,
    updatePlace,
    getPopularPlaces,
    getPlaceById,
    getMyPlaces,
    addReview,
    getPlaceReviews,
    deleteReview
};