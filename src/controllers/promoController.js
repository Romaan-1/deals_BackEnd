const db = require('../config/db');
const { removeUnusedUploads } = require('../utils/uploads');
const { checkPlaceAccess, checkPromotionAccess } = require('../utils/ownership');
const { toId, str, isSafeImageValue, isSafeLink, parseDate } = require('../utils/validate');

// Спільний SELECT для акцій з даними закладу
const PROMO_SELECT = `
    SELECT
        pr.*,
        pl.name        AS place_name,
        pl.address,
        pl.category_id,
        pl.region_id,
        pl.rating      AS place_rating,
        pl.is_verified AS place_is_verified,
        (pl.rejection_reason IS NOT NULL) AS place_is_rejected,
        r.name         AS region_name,
        c.name         AS category_name
    FROM promotions pr
    JOIN places pl ON pl.id = pr.place_id
    LEFT JOIN regions r ON r.id = pl.region_id
    LEFT JOIN categories c ON c.id = pl.category_id
`;

const ACTIVE_SQL = `pr.is_active = TRUE AND pr.is_hidden = FALSE AND (pr.end_date IS NULL OR pr.end_date > NOW())`;

// Перевірка полів форми акції
const readPromoForm = (body) => {
    const endDate = parseDate(body.end_date);
    const data = {
        place_id: toId(body.place_id),
        title: str(body.title, 200),
        description: str(body.description, 3000),
        discount_value: str(body.discount_value, 50),
        image_url: str(body.image_url, 2000),
        link_url: str(body.link_url, 2000) || null,
        end_date: endDate,
        is_active: body.is_active === undefined ? true : Boolean(body.is_active)
    };

    if (!data.place_id || !data.title || !data.discount_value) {
        return { error: 'Вкажіть заклад, назву акції та розмір знижки' };
    }
    if (endDate === undefined) {
        return { error: 'Некоректна дата завершення акції' };
    }
    if (!isSafeImageValue(data.image_url)) {
        return { error: 'Зображення має бути посиланням http(s), завантаженим файлом або емодзі' };
    }
    if (!isSafeLink(data.link_url)) {
        return { error: 'Посилання на акцію має починатися з http:// або https://' };
    }
    return { data };
};

// Відсоток знижки з тексту ("-35%" -> 35, "1+1" -> 0) - для фільтра й сортування
const DISCOUNT_PERCENT_SQL = `COALESCE(substring(pr.discount_value from '(\\d+)\\s*%')::int, 0)`;

const SORTS = {
    newest: 'pr.id DESC',
    discount: `${DISCOUNT_PERCENT_SQL} DESC, pr.id DESC`,
    ending_soon: 'pr.end_date ASC NULLS LAST, pr.id DESC',
    rating: 'pl.rating DESC NULLS LAST, pr.id DESC'
};

// 1. Публічний каталог: лише активні акції перевірених закладів.
// Параметри: category_id, region_id, search, sort (newest|discount|ending_soon|rating),
// min_discount (відсоток), ending_within_hours, limit + offset (пагінація).
// Загальна кількість знайдених акцій повертається в заголовку X-Total-Count.
const getPromotions = async (req, res) => {
    const categoryId = toId(req.query.category_id);
    const regionId = toId(req.query.region_id);
    const search = str(req.query.search, 100);
    const minDiscount = Math.min(100, Math.max(0, parseInt(req.query.min_discount, 10) || 0));
    const endingWithin = Math.min(24 * 30, Math.max(0, parseInt(req.query.ending_within_hours, 10) || 0));
    const sort = SORTS[req.query.sort] ? req.query.sort : 'newest';
    const limit = Math.min(60, Math.max(0, parseInt(req.query.limit, 10) || 0)); // 0 = без обмеження
    const offset = Math.max(0, parseInt(req.query.offset, 10) || 0);

    const params = [];
    let where = `WHERE pl.is_verified = TRUE AND ${ACTIVE_SQL}`;

    if (categoryId) {
        params.push(categoryId);
        where += ` AND pl.category_id = $${params.length}`;
    }
    if (regionId) {
        params.push(regionId);
        where += ` AND pl.region_id = $${params.length}`;
    }
    if (search) {
        params.push(`%${search}%`);
        where += ` AND (pr.title ILIKE $${params.length}
                    OR pr.description ILIKE $${params.length}
                    OR pl.name ILIKE $${params.length})`;
    }
    if (minDiscount) {
        params.push(minDiscount);
        where += ` AND ${DISCOUNT_PERCENT_SQL} >= $${params.length}`;
    }
    if (endingWithin) {
        params.push(endingWithin);
        where += ` AND pr.end_date IS NOT NULL AND pr.end_date <= NOW() + ($${params.length} || ' hours')::interval`;
    }

    try {
        const countRes = await db.query(
            `SELECT COUNT(*)::int AS total FROM promotions pr JOIN places pl ON pl.id = pr.place_id ${where}`,
            params
        );

        let query = `${PROMO_SELECT} ${where} ORDER BY ${SORTS[sort]}`;
        const pageParams = [...params];
        if (limit) {
            pageParams.push(limit, offset);
            query += ` LIMIT $${pageParams.length - 1} OFFSET $${pageParams.length}`;
        }

        const result = await db.query(query, pageParams);
        res.set('X-Total-Count', String(countRes.rows[0].total));
        res.json(result.rows);
    } catch (error) {
        console.error('❌ Помилка getPromotions:', error.message);
        res.status(500).json({ error: 'Помилка завантаження акцій' });
    }
};

// Одна акція за id: для сторінки /promo/:id та прев'ю посилань у месенджерах.
// Завершена акція теж повертається (is_expired), щоб старе посилання пояснювало, що сталося.
const getPromotionById = async (req, res) => {
    const id = toId(req.params.id);
    if (!id) return res.status(404).json({ error: 'Акцію не знайдено' });

    try {
        const result = await db.query(
            `${PROMO_SELECT}
             WHERE pr.id = $1 AND pl.is_verified = TRUE AND pr.is_active = TRUE AND pr.is_hidden = FALSE`,
            [id]
        );
        if (result.rowCount === 0) return res.status(404).json({ error: 'Акцію не знайдено' });

        const { hidden_reason, is_hidden, ...promo } = result.rows[0];
        res.json({
            ...promo,
            is_expired: Boolean(promo.end_date) && new Date(promo.end_date).getTime() <= Date.now()
        });
    } catch (error) {
        console.error('❌ Помилка getPromotionById:', error.message);
        res.status(500).json({ error: 'Помилка завантаження акції' });
    }
};

// 2. Акції моїх закладів (кабінет мерчанта): усі, включно з завершеними
// і тими, що чекають модерації закладу. Адмін бачить усі акції платформи.
const getMyPromotions = async (req, res) => {
    const isAdmin = req.user.role === 'admin';
    try {
        const result = await db.query(
            `${PROMO_SELECT}
             ${isAdmin ? '' : 'WHERE pl.merchant_id = $1'}
             ORDER BY pr.id DESC`,
            isAdmin ? [] : [req.user.id]
        );
        res.json(result.rows);
    } catch (error) {
        console.error('❌ Помилка getMyPromotions:', error.message);
        res.status(500).json({ error: 'Помилка завантаження ваших акцій' });
    }
};

// 3. Створити акцію - лише для власного закладу
const createPromotion = async (req, res) => {
    const { data, error } = readPromoForm(req.body);
    if (error) return res.status(400).json({ error });

    if (data.end_date && data.end_date.getTime() <= Date.now()) {
        return res.status(400).json({ error: 'Дата завершення має бути в майбутньому' });
    }

    try {
        const access = await checkPlaceAccess(req.user, data.place_id);
        if (access.error) return res.status(access.status).json({ error: access.error });

        const result = await db.query(
            `INSERT INTO promotions
               (place_id, title, description, discount_value, image_url, link_url, end_date, is_active)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             RETURNING *`,
            [data.place_id, data.title, data.description, data.discount_value,
            data.image_url, data.link_url, data.end_date, data.is_active]
        );

        const created = result.rows[0];
        if (!access.place.is_verified) {
            created.message = 'Акцію збережено. Вона з\'явиться в каталозі після перевірки закладу.';
        }
        res.status(201).json(created);
    } catch (error) {
        console.error('❌ Помилка createPromotion:', error.message);
        res.status(500).json({ error: 'Помилка створення акції' });
    }
};

// 4. Оновити акцію - лише свою; перенести можна теж лише у свій заклад
const updatePromotion = async (req, res) => {
    const promoId = toId(req.params.id);
    if (!promoId) return res.status(404).json({ error: 'Акцію не знайдено' });

    const { data, error } = readPromoForm(req.body);
    if (error) return res.status(400).json({ error });

    try {
        const promoAccess = await checkPromotionAccess(req.user, promoId);
        if (promoAccess.error) return res.status(promoAccess.status).json({ error: promoAccess.error });

        if (Number(data.place_id) !== Number(promoAccess.promotion.place_id)) {
            const placeAccess = await checkPlaceAccess(req.user, data.place_id);
            if (placeAccess.error) return res.status(placeAccess.status).json({ error: placeAccess.error });
        }

        // Якщо форма не передала is_active — залишаємо поточне значення
        const isActive = req.body.is_active === undefined ? promoAccess.promotion.is_active : data.is_active;

        const result = await db.query(
            `UPDATE promotions
             SET place_id = $1, title = $2, description = $3, discount_value = $4,
                 image_url = $5, link_url = $6, end_date = $7, is_active = $8
             WHERE id = $9
             RETURNING *`,
            [data.place_id, data.title, data.description, data.discount_value,
            data.image_url, data.link_url, data.end_date, isActive, promoId]
        );

        res.json(result.rows[0]);
    } catch (error) {
        console.error('❌ Помилка updatePromotion:', error.message);
        res.status(500).json({ error: 'Помилка оновлення акції' });
    }
};

// 5. Видалити акцію - власник закладу або адмін
const deletePromotion = async (req, res) => {
    const promoId = toId(req.params.id);
    if (!promoId) return res.status(404).json({ error: 'Акцію не знайдено' });

    try {
        const access = await checkPromotionAccess(req.user, promoId);
        if (access.error) return res.status(access.status).json({ error: access.error });

        await db.query('DELETE FROM promotions WHERE id = $1', [promoId]);
        await removeUnusedUploads([access.promotion.image_url]);
        res.json({ message: 'Акцію успішно видалено' });
    } catch (error) {
        console.error('❌ Помилка deletePromotion:', error.message);
        res.status(500).json({ error: 'Помилка видалення акції' });
    }
};

module.exports = {
    getPromotions,
    getPromotionById,
    getMyPromotions,
    createPromotion,
    updatePromotion,
    deletePromotion
};