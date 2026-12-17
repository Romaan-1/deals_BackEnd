const db = require('../config/db');

// Перевіряє, що користувач може керувати закладом: адмін — будь-яким, мерчант — лише своїм.
// Повертає { place } або { status, error } для відповіді клієнту.
const checkPlaceAccess = async (user, placeId) => {
    const result = await db.query('SELECT * FROM places WHERE id = $1', [placeId]);
    const place = result.rows[0];

    if (!place) return { status: 404, error: 'Заклад не знайдено' };
    if (user.role !== 'admin' && Number(place.merchant_id) !== Number(user.id)) {
        return { status: 403, error: 'Цей заклад належить іншому власнику' };
    }
    return { place };
};

// Те саме для акції (через заклад, якому вона належить)
const checkPromotionAccess = async (user, promotionId) => {
    const result = await db.query(
        `SELECT pr.*, pl.merchant_id
         FROM promotions pr
         JOIN places pl ON pl.id = pr.place_id
         WHERE pr.id = $1`,
        [promotionId]
    );
    const promotion = result.rows[0];

    if (!promotion) return { status: 404, error: 'Акцію не знайдено' };
    if (user.role !== 'admin' && Number(promotion.merchant_id) !== Number(user.id)) {
        return { status: 403, error: 'Ви можете змінювати лише акції своїх закладів' };
    }
    return { promotion };
};

module.exports = { checkPlaceAccess, checkPromotionAccess };
