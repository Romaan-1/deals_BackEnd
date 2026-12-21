const crypto = require('crypto');
const db = require('../config/db');
const { toId } = require('../utils/validate');

// Аналітика для бізнесу (вимога 121): перегляди, кліки «Забрати», збереження в обране.
// Дні рахуються за київським часом, щоб «сьогодні» на графіку збігалося з реальним днем.
const TZ = 'Europe/Kyiv';
const CLIENT_EVENTS = ['view', 'click', 'place_view'];
const MAX_BATCH = 30;

// Повторна подія від того самого відвідувача в цьому вікні не рахується
const DEDUP_WINDOW = {
    view: '30 minutes',
    place_view: '30 minutes',
    click: '1 minute',
    favorite: '1 day'
};

const LIVE_PROMO_SQL = `pr.is_active = TRUE AND pr.is_hidden = FALSE AND (pr.end_date IS NULL OR pr.end_date > NOW())`;

const hashVisitor = (value) => crypto.createHash('sha256').update(value).digest('hex');

// Залогінений рахується за акаунтом (з телефона й ноутбука — одна людина), гість — за анонімним id з браузера
const visitorKey = (req) => {
    if (req.user) return hashVisitor(`u:${req.user.id}`);
    const raw = typeof req.body.visitor_id === 'string' ? req.body.visitor_id.trim() : '';
    if (!/^[A-Za-z0-9-]{8,64}$/.test(raw)) return null;
    return hashVisitor(`v:${raw}`);
};

// Власник закладу й адмін не накручують статистику своїми переглядами
const isOwnTraffic = (user, merchantId) => Boolean(user) && (user.role === 'admin' || user.id === merchantId);

const insertEvent = (placeId, promotionId, type, visitorHash) =>
    db.query(
        `INSERT INTO promotion_events (place_id, promotion_id, event_type, visitor_hash)
         SELECT $1::int, $2::int, $3::varchar, $4::varchar
         WHERE NOT EXISTS (
             SELECT 1 FROM promotion_events
             WHERE visitor_hash = $4::varchar AND event_type = $3::varchar
               AND promotion_id IS NOT DISTINCT FROM $2::int AND place_id = $1::int
               AND created_at > NOW() - $5::interval
         )
         RETURNING id`,
        [placeId, promotionId, type, visitorHash, DEDUP_WINDOW[type]]
    );

// 📈 POST /api/events — фронтенд надсилає пачку подій раз на кілька секунд
const trackEvents = async (req, res) => {
    const visitorHash = visitorKey(req);
    if (!visitorHash) return res.status(400).json({ error: 'Потрібен visitor_id' });

    const events = Array.isArray(req.body.events) ? req.body.events.slice(0, MAX_BATCH) : [];
    if (events.length === 0) return res.status(400).json({ error: 'Немає подій' });

    let accepted = 0;
    try {
        for (const ev of events) {
            const type = ev && ev.type;
            if (!CLIENT_EVENTS.includes(type)) continue;

            if (type === 'place_view') {
                const placeId = toId(ev.place_id);
                if (!placeId) continue;
                const place = await db.query('SELECT id, merchant_id FROM places WHERE id = $1 AND is_verified = TRUE', [placeId]);
                if (!place.rows[0] || isOwnTraffic(req.user, place.rows[0].merchant_id)) continue;
                const r = await insertEvent(placeId, null, type, visitorHash);
                accepted += r.rowCount;
                continue;
            }

            // view / click: заклад беремо з бази, а не від клієнта
            const promotionId = toId(ev.promotion_id);
            if (!promotionId) continue;
            const promo = await db.query(
                `SELECT pr.place_id, pl.merchant_id
                 FROM promotions pr JOIN places pl ON pl.id = pr.place_id
                 WHERE pr.id = $1 AND pl.is_verified = TRUE AND ${LIVE_PROMO_SQL}`,
                [promotionId]
            );
            if (!promo.rows[0] || isOwnTraffic(req.user, promo.rows[0].merchant_id)) continue;
            const r = await insertEvent(promo.rows[0].place_id, promotionId, type, visitorHash);
            accepted += r.rowCount;
        }
        res.status(202).json({ accepted });
    } catch (error) {
        console.error('❌ Помилка trackEvents:', error.message);
        res.status(500).json({ error: 'Помилка збереження подій' });
    }
};

// Викликається з favoriteController після успішного додавання в обране.
// Помилка аналітики не повинна ламати саме додавання, тому тут лише лог.
const recordFavoriteEvent = async (user, promotionId) => {
    try {
        const promo = await db.query(
            `SELECT pr.place_id, pl.merchant_id FROM promotions pr JOIN places pl ON pl.id = pr.place_id WHERE pr.id = $1`,
            [promotionId]
        );
        if (!promo.rows[0] || isOwnTraffic(user, promo.rows[0].merchant_id)) return;
        await insertEvent(promo.rows[0].place_id, promotionId, 'favorite', hashVisitor(`u:${user.id}`));
    } catch (error) {
        console.error('❌ Не вдалося записати подію favorite:', error.message);
    }
};

const ctr = (clicks, views) => (views > 0 ? Math.round((clicks / views) * 1000) / 10 : 0);

// 📊 GET /api/merchant/analytics?days=7|30&place_id=
const getAnalytics = async (req, res) => {
    const days = Number(req.query.days) === 30 ? 30 : 7;
    const placeFilter = req.query.place_id ? toId(req.query.place_id) : null;
    if (req.query.place_id && !placeFilter) return res.status(400).json({ error: 'Некоректний place_id' });

    const isAdmin = req.user.role === 'admin';

    try {
        // Заклади, доступні користувачу (адмін бачить усі)
        const placesRes = await db.query(
            `SELECT id, name FROM places ${isAdmin ? '' : 'WHERE merchant_id = $1'} ORDER BY name`,
            isAdmin ? [] : [req.user.id]
        );
        const placeIds = placesRes.rows.map((p) => p.id);
        if (placeFilter && !placeIds.includes(placeFilter)) {
            return res.status(403).json({ error: 'Це не ваш заклад' });
        }
        const scope = placeFilter ? [placeFilter] : placeIds;

        // Межі періоду: з початку дня (days-1) днів тому до кінця сьогодні; попередній період — стільки ж днів перед ним
        const bounds = await db.query(
            `SELECT to_char((NOW() AT TIME ZONE $1)::date - ($2::int - 1), 'YYYY-MM-DD') AS from_date,
                    to_char((NOW() AT TIME ZONE $1)::date, 'YYYY-MM-DD') AS to_date,
                    (((NOW() AT TIME ZONE $1)::date - ($2::int - 1))::timestamp AT TIME ZONE $1) AS start_ts,
                    (((NOW() AT TIME ZONE $1)::date - (2 * $2::int - 1))::timestamp AT TIME ZONE $1) AS prev_start_ts`,
            [TZ, days]
        );
        const { from_date: fromDate, to_date: toDate, start_ts: startTs, prev_start_ts: prevStartTs } = bounds.rows[0];

        const dailyRes = await db.query(
            `WITH d AS (
                 SELECT generate_series($3::date, $4::date, INTERVAL '1 day')::date AS day
             ),
             ev AS (
                 SELECT (created_at AT TIME ZONE $1)::date AS day, event_type
                 FROM promotion_events
                 WHERE place_id = ANY($2::int[]) AND created_at >= $5
             )
             SELECT to_char(d.day, 'YYYY-MM-DD') AS date,
                    COUNT(ev.event_type) FILTER (WHERE ev.event_type = 'view')::int       AS views,
                    COUNT(ev.event_type) FILTER (WHERE ev.event_type = 'click')::int      AS clicks,
                    COUNT(ev.event_type) FILTER (WHERE ev.event_type = 'favorite')::int   AS favorites,
                    COUNT(ev.event_type) FILTER (WHERE ev.event_type = 'place_view')::int AS place_views
             FROM d LEFT JOIN ev ON ev.day = d.day
             GROUP BY d.day ORDER BY d.day`,
            [TZ, scope, fromDate, toDate, startTs]
        );

        const totalsQuery = (from, to) =>
            db.query(
                `SELECT COUNT(*) FILTER (WHERE event_type = 'view')::int       AS views,
                        COUNT(*) FILTER (WHERE event_type = 'click')::int      AS clicks,
                        COUNT(*) FILTER (WHERE event_type = 'favorite')::int   AS favorites,
                        COUNT(*) FILTER (WHERE event_type = 'place_view')::int AS place_views,
                        COUNT(DISTINCT visitor_hash) FILTER (WHERE event_type IN ('view', 'place_view'))::int AS visitors
                 FROM promotion_events
                 WHERE place_id = ANY($1::int[]) AND created_at >= $2 ${to ? 'AND created_at < $3' : ''}`,
                to ? [scope, from, to] : [scope, from]
            );
        const [current, previous] = await Promise.all([totalsQuery(startTs), totalsQuery(prevStartTs, startTs)]);

        const topRes = await db.query(
            `SELECT pr.id, pr.title, pr.discount_value, pr.image_url, pl.name AS place_name,
                    (${LIVE_PROMO_SQL}) AS is_live,
                    COUNT(e.id) FILTER (WHERE e.event_type = 'view')::int     AS views,
                    COUNT(e.id) FILTER (WHERE e.event_type = 'click')::int    AS clicks,
                    COUNT(e.id) FILTER (WHERE e.event_type = 'favorite')::int AS favorites
             FROM promotions pr
             JOIN places pl ON pl.id = pr.place_id
             LEFT JOIN promotion_events e ON e.promotion_id = pr.id AND e.created_at >= $2
             WHERE pr.place_id = ANY($1::int[])
             GROUP BY pr.id, pl.name
             ORDER BY views DESC, clicks DESC, pr.id DESC
             LIMIT 10`,
            [scope, startTs]
        );

        const withCtr = (t) => ({ ...t, ctr: ctr(t.clicks, t.views) });

        res.json({
            days,
            from: fromDate,
            to: toDate,
            timezone: TZ,
            places: placesRes.rows,
            place_id: placeFilter,
            totals: withCtr(current.rows[0]),
            previous: withCtr(previous.rows[0]),
            daily: dailyRes.rows,
            top: topRes.rows.map(withCtr)
        });
    } catch (error) {
        console.error('❌ Помилка getAnalytics:', error.message);
        res.status(500).json({ error: 'Помилка завантаження аналітики' });
    }
};

module.exports = { trackEvents, getAnalytics, recordFavoriteEvent };
