const db = require('../config/db');
const { toId, str } = require('../utils/validate');

const ROLES = ['user', 'merchant', 'admin'];

// 1. Усі користувачі
const getAllUsers = async (req, res) => {
    try {
        const result = await db.query(
            'SELECT id, email, full_name, role, created_at FROM users ORDER BY id DESC'
        );
        res.json(result.rows);
    } catch (error) {
        console.error('❌ Помилка отримання користувачів:', error.message);
        res.status(500).json({ error: 'Помилка сервера' });
    }
};

// 2. Змінити роль. Адмін не може зняти права сам із себе,
// а останнього адміністратора не можна понизити — інакше платформа лишиться без адміна.
const updateUserRole = async (req, res) => {
    const userId = toId(req.params.id);
    const { role } = req.body;

    if (!userId) return res.status(404).json({ error: 'Користувача не знайдено' });
    if (!ROLES.includes(role)) {
        return res.status(400).json({ error: 'Некоректна роль' });
    }
    if (Number(userId) === Number(req.user.id) && role !== 'admin') {
        return res.status(400).json({ error: 'Не можна зняти права адміністратора з себе' });
    }

    try {
        if (role !== 'admin') {
            const target = await db.query('SELECT role FROM users WHERE id = $1', [userId]);
            if (target.rows[0]?.role === 'admin') {
                const admins = await db.query("SELECT COUNT(*)::int AS n FROM users WHERE role = 'admin'");
                if (admins.rows[0].n <= 1) {
                    return res.status(400).json({ error: 'Це останній адміністратор платформи' });
                }
            }
        }

        const result = await db.query(
            'UPDATE users SET role = $1 WHERE id = $2 RETURNING id, email, full_name, role',
            [role, userId]
        );
        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Користувача не знайдено' });
        }

        res.json({ message: 'Роль успішно змінено', user: result.rows[0] });
    } catch (error) {
        console.error('❌ Помилка зміни ролі:', error.message);
        res.status(500).json({ error: 'Помилка сервера' });
    }
};

// 3. Підтвердити (true) або повернути на модерацію (false) заклад
const approvePlace = async (req, res) => {
    const placeId = toId(req.params.id);
    if (!placeId) return res.status(404).json({ error: 'Заклад не знайдено' });
    if (typeof req.body.is_verified !== 'boolean') {
        return res.status(400).json({ error: 'Поле is_verified має бути true або false' });
    }

    try {
        // Підтвердження знімає попереднє відхилення
        const result = await db.query(
            'UPDATE places SET is_verified = $1, rejection_reason = NULL WHERE id = $2 RETURNING *',
            [req.body.is_verified, placeId]
        );
        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Заклад не знайдено' });
        }

        res.json({ message: 'Статус закладу оновлено', place: result.rows[0] });
    } catch (error) {
        console.error('❌ Помилка модерації:', error.message);
        res.status(500).json({ error: 'Помилка сервера' });
    }
};

// 4. Заклади на модерації (з даними власника)
const getPendingPlaces = async (req, res) => {
    try {
        const result = await db.query(
            `SELECT p.*, c.name AS category_name, r.name AS region_name,
                    u.full_name AS merchant_name, u.email AS merchant_email
             FROM places p
             LEFT JOIN categories c ON p.category_id = c.id
             LEFT JOIN regions r ON p.region_id = r.id
             LEFT JOIN users u ON p.merchant_id = u.id
             WHERE p.is_verified = FALSE AND p.rejection_reason IS NULL
             ORDER BY p.id DESC`
        );
        res.json(result.rows);
    } catch (error) {
        console.error('❌ Помилка отримання закладів на модерацію:', error.message);
        res.status(500).json({ error: 'Помилка сервера' });
    }
};

// 4a. Відхилити заклад з причиною (вимога 114). Мерчант бачить причину в кабінеті,
// а після редагування заклад автоматично повертається в чергу модерації.
const rejectPlace = async (req, res) => {
    const placeId = toId(req.params.id);
    const reason = str(req.body.reason, 500);
    if (!placeId) return res.status(404).json({ error: 'Заклад не знайдено' });
    if (!reason || reason.length < 3) {
        return res.status(400).json({ error: 'Вкажіть причину відхилення (від 3 символів)' });
    }

    try {
        const result = await db.query(
            'UPDATE places SET is_verified = FALSE, rejection_reason = $1 WHERE id = $2 RETURNING *',
            [reason, placeId]
        );
        if (result.rows.length === 0) return res.status(404).json({ error: 'Заклад не знайдено' });
        res.json({ message: 'Заклад відхилено', place: result.rows[0] });
    } catch (error) {
        console.error('❌ Помилка відхилення закладу:', error.message);
        res.status(500).json({ error: 'Помилка сервера' });
    }
};

// 4b. Відхилені заклади (для вкладки модерації)
const getRejectedPlaces = async (req, res) => {
    try {
        const result = await db.query(
            `SELECT p.*, c.name AS category_name, r.name AS region_name,
                    u.full_name AS merchant_name, u.email AS merchant_email
             FROM places p
             LEFT JOIN categories c ON p.category_id = c.id
             LEFT JOIN regions r ON p.region_id = r.id
             LEFT JOIN users u ON p.merchant_id = u.id
             WHERE p.is_verified = FALSE AND p.rejection_reason IS NOT NULL
             ORDER BY p.id DESC`
        );
        res.json(result.rows);
    } catch (error) {
        console.error('❌ Помилка отримання відхилених закладів:', error.message);
        res.status(500).json({ error: 'Помилка сервера' });
    }
};

// 4c. Приховати / показати акцію (вимога 114). Прихована акція зникає з каталогу,
// сторінки закладу й обраного; мерчант бачить її в кабінеті з причиною.
const setPromotionVisibility = async (req, res) => {
    const promoId = toId(req.params.id);
    if (!promoId) return res.status(404).json({ error: 'Акцію не знайдено' });
    if (typeof req.body.is_hidden !== 'boolean') {
        return res.status(400).json({ error: 'Поле is_hidden має бути true або false' });
    }
    const reason = req.body.is_hidden ? str(req.body.reason, 500) || null : null;

    try {
        const result = await db.query(
            'UPDATE promotions SET is_hidden = $1, hidden_reason = $2 WHERE id = $3 RETURNING *',
            [req.body.is_hidden, reason, promoId]
        );
        if (result.rows.length === 0) return res.status(404).json({ error: 'Акцію не знайдено' });
        res.json({
            message: req.body.is_hidden ? 'Акцію приховано' : 'Акцію знову показано',
            promotion: result.rows[0]
        });
    } catch (error) {
        console.error('❌ Помилка зміни видимості акції:', error.message);
        res.status(500).json({ error: 'Помилка сервера' });
    }
};

// 5. Усі акції платформи (включно з завершеними і з неперевірених закладів)
const getAllPromotions = async (req, res) => {
    try {
        const result = await db.query(
            `SELECT pr.*, pl.name AS place_name, pl.address, pl.is_verified AS place_is_verified,
                    r.name AS region_name,
                    (pr.is_active = TRUE AND pr.is_hidden = FALSE AND (pr.end_date IS NULL OR pr.end_date > NOW())) AS is_live
             FROM promotions pr
             JOIN places pl ON pl.id = pr.place_id
             LEFT JOIN regions r ON r.id = pl.region_id
             ORDER BY pr.id DESC`
        );
        res.json(result.rows);
    } catch (error) {
        console.error('❌ Помилка отримання акцій для адміна:', error.message);
        res.status(500).json({ error: 'Помилка сервера' });
    }
};

// 6. Статистика платформи
const getAdminStats = async (req, res) => {
    try {
        const [placesRes, promosRes, usersRes] = await Promise.all([
            db.query(`
                SELECT COUNT(*)::int AS total,
                       COUNT(*) FILTER (WHERE is_verified)::int AS verified,
                       COUNT(*) FILTER (WHERE NOT is_verified AND rejection_reason IS NULL)::int AS pending,
                       COUNT(*) FILTER (WHERE NOT is_verified AND rejection_reason IS NOT NULL)::int AS rejected
                FROM places`),
            db.query(`
                SELECT COUNT(*)::int AS total,
                       COUNT(*) FILTER (WHERE is_active AND NOT is_hidden AND (end_date IS NULL OR end_date > NOW()))::int AS active,
                       COUNT(*) FILTER (WHERE is_hidden)::int AS hidden
                FROM promotions`),
            db.query(`
                SELECT COUNT(*)::int AS total,
                       COUNT(*) FILTER (WHERE role = 'user')::int AS users_count,
                       COUNT(*) FILTER (WHERE role = 'merchant')::int AS merchants_count,
                       COUNT(*) FILTER (WHERE role = 'admin')::int AS admins_count
                FROM users`)
        ]);

        res.json({
            places: placesRes.rows[0],
            promotions: promosRes.rows[0],
            users: usersRes.rows[0]
        });
    } catch (error) {
        console.error('❌ Помилка отримання статистики:', error.message);
        res.status(500).json({ error: 'Помилка сервера при отриманні статистики' });
    }
};

// 🏪 Усі заклади платформи для вкладки «Заклади» в адмінці
const getAllPlaces = async (req, res) => {
    try {
        const result = await db.query(
            `SELECT p.id, p.name, p.slug, p.address, p.logo_url, p.rating, p.is_verified, p.rejection_reason,
                    p.created_at, c.name AS category_name, r.name AS region_name,
                    u.full_name AS merchant_name, u.email AS merchant_email,
                    CASE WHEN p.is_verified THEN 'verified'
                         WHEN p.rejection_reason IS NOT NULL THEN 'rejected'
                         ELSE 'pending' END AS status,
                    (SELECT COUNT(*) FROM promotions pr WHERE pr.place_id = p.id)::int AS promotions_count,
                    (SELECT COUNT(*) FROM promotions pr WHERE pr.place_id = p.id
                       AND pr.is_active AND NOT pr.is_hidden AND (pr.end_date IS NULL OR pr.end_date > NOW()))::int AS active_promotions_count,
                    (SELECT COUNT(*) FROM reviews rv WHERE rv.place_id = p.id)::int AS reviews_count
             FROM places p
             LEFT JOIN categories c ON p.category_id = c.id
             LEFT JOIN regions r ON p.region_id = r.id
             LEFT JOIN users u ON p.merchant_id = u.id
             ORDER BY p.id DESC`
        );
        res.json(result.rows);
    } catch (error) {
        console.error('❌ Помилка отримання закладів:', error.message);
        res.status(500).json({ error: 'Помилка сервера' });
    }
};

module.exports = {
    getAllPlaces,
    getAllUsers,
    updateUserRole,
    approvePlace,
    getPendingPlaces,
    rejectPlace,
    getRejectedPlaces,
    setPromotionVisibility,
    getAllPromotions,
    getAdminStats
};