-- =====================================================================
-- PromoHUB — тестові дані для демонстрації
-- Запуск після schema.sql:  psql -U postgres -d promo -f db/seed.sql
--
-- Тестові акаунти (пароль у всіх: Promo2026!):
--   admin@promohub.ua     — адміністратор
--   merchant@promohub.ua  — представник закладу
--   user@promohub.ua      — звичайний користувач
-- Не використовуйте ці паролі на реальному сервері!
-- =====================================================================
BEGIN;
INSERT INTO users (email, password_hash, full_name, role)
VALUES (
        'admin@promohub.ua',
        '$2b$10$o.FBhvvofhmUSRc6mqtNCeMMVp1TaKYJJj4crPA3ID7dXuInTWYd.',
        'Адміністратор PromoHUB',
        'admin'
    ),
    (
        'merchant@promohub.ua',
        '$2b$10$o.FBhvvofhmUSRc6mqtNCeMMVp1TaKYJJj4crPA3ID7dXuInTWYd.',
        'Тестовий Мерчант',
        'merchant'
    ),
    (
        'user@promohub.ua',
        '$2b$10$o.FBhvvofhmUSRc6mqtNCeMMVp1TaKYJJj4crPA3ID7dXuInTWYd.',
        'Тестовий Користувач',
        'user'
    ) ON CONFLICT (email) DO NOTHING;
INSERT INTO regions (name, slug)
VALUES ('Київ', 'kyiv'),
    ('Львів', 'lviv'),
    ('Івано-Франківськ', 'ivano-frankivsk'),
    ('Коломия', 'kolomyia'),
    ('Одеса', 'odesa'),
    ('Харків', 'kharkiv') ON CONFLICT (slug) DO NOTHING;
INSERT INTO categories (name, slug, icon)
VALUES ('Кав''ярні та кафе', 'kavyarni-ta-kafe', '☕'),
    (
        'Ресторани та піца',
        'restorany-ta-pitsa',
        '🍕'
    ),
    (
        'Супермаркети',
        'supermarkety',
        '🛒'
    ),
    (
        'Електроніка',
        'elektronika',
        '💻'
    ),
    (
        'Шопінг та одяг',
        'shopinh-ta-odyah',
        '👕'
    ),
    (
        'Краса та здоров''я',
        'krasa-ta-zdorovya',
        '💄'
    ) ON CONFLICT (slug) DO NOTHING;
-- Два перевірені заклади і один на модерації
INSERT INTO places (
        merchant_id,
        category_id,
        region_id,
        name,
        slug,
        address,
        logo_url,
        working_hours,
        phone,
        is_verified
    )
SELECT u.id,
    c.id,
    r.id,
    v.name,
    v.slug,
    v.address,
    v.logo,
    v.hours,
    v.phone,
    v.verified
FROM (
        VALUES (
                'kavyarni-ta-kafe',
                'kolomyia',
                'Кава на Театральній',
                'kava-na-teatralnii',
                'вул. Театральна, 12',
                '☕',
                'Пн–Нд 08:00–21:00',
                '+380 67 000 00 01',
                TRUE
            ),
            (
                'elektronika',
                'lviv',
                'ТехноДім',
                'tekhnodim',
                'просп. Свободи, 5',
                '💻',
                'Пн–Нд 10:00–20:00',
                '+380 67 000 00 02',
                TRUE
            ),
            (
                'supermarkety',
                'kolomyia',
                'Свіжий Маркет',
                'svizhyi-market',
                'вул. Франка, 3',
                '🛒',
                'Щодня 07:00–23:00',
                '+380 67 000 00 03',
                FALSE
            )
    ) AS v(
        cat,
        reg,
        name,
        slug,
        address,
        logo,
        hours,
        phone,
        verified
    )
    JOIN categories c ON c.slug = v.cat
    JOIN regions r ON r.slug = v.reg
    JOIN users u ON u.email = 'merchant@promohub.ua' ON CONFLICT (slug) DO NOTHING;
INSERT INTO promotions (
        place_id,
        title,
        description,
        discount_value,
        image_url,
        end_date
    )
SELECT p.id,
    v.title,
    v.descr,
    v.discount,
    v.img,
    NOW() + v.lasts
FROM (
        VALUES (
                'kava-na-teatralnii',
                '1+1 на капучино до 11:00',
                'Друга чашка в подарунок щоранку.',
                '1+1',
                '☕',
                INTERVAL '7 days'
            ),
            (
                'kava-na-teatralnii',
                'Круасан за півціни до кави',
                'Діє на всі круасани з будь-яким напоєм.',
                '-50%',
                '🥐',
                INTERVAL '20 hours'
            ),
            (
                'tekhnodim',
                'Знижка на ноутбуки',
                'Вибрані моделі ноутбуків зі знижкою.',
                '-25%',
                '💻',
                INTERVAL '14 days'
            ),
            (
                'svizhyi-market',
                'Фрукти за суперціною',
                'Ця акція з''явиться після модерації закладу.',
                '-30%',
                '🍎',
                INTERVAL '5 days'
            )
    ) AS v(place_slug, title, descr, discount, img, lasts)
    JOIN places p ON p.slug = v.place_slug
WHERE NOT EXISTS (
        SELECT 1
        FROM promotions x
        WHERE x.place_id = p.id
            AND x.title = v.title
    );
-- Додаткові перевірені заклади для демонстрації каталогу та пагінації
INSERT INTO places (
        merchant_id,
        category_id,
        region_id,
        name,
        slug,
        address,
        logo_url,
        working_hours,
        phone,
        is_verified
    )
SELECT u.id,
    c.id,
    r.id,
    v.name,
    v.slug,
    v.address,
    v.logo,
    v.hours,
    v.phone,
    TRUE
FROM (
        VALUES (
                'restorany-ta-pitsa',
                'kolomyia',
                'Піцерія «Нонна»',
                'pitseriia-nonna',
                'вул. Шевченка, 7',
                '🍕',
                'Щодня 11:00–23:00',
                '+380 67 000 00 04'
            ),
            (
                'shopinh-ta-odyah',
                'lviv',
                'Модний Дім',
                'modnyi-dim',
                'вул. Городоцька, 20',
                '👕',
                'Пн–Нд 10:00–21:00',
                '+380 67 000 00 05'
            ),
            (
                'krasa-ta-zdorovya',
                'kyiv',
                'Студія краси «Ліра»',
                'studiia-lira',
                'вул. Хрещатик, 15',
                '💄',
                'Пн–Сб 09:00–20:00',
                '+380 67 000 00 06'
            )
    ) AS v(
        cat,
        reg,
        name,
        slug,
        address,
        logo,
        hours,
        phone
    )
    JOIN categories c ON c.slug = v.cat
    JOIN regions r ON r.slug = v.reg
    JOIN users u ON u.email = 'merchant@promohub.ua' ON CONFLICT (slug) DO NOTHING;
INSERT INTO promotions (
        place_id,
        title,
        description,
        discount_value,
        image_url,
        end_date
    )
SELECT p.id,
    v.title,
    v.descr,
    v.discount,
    v.img,
    CASE
        WHEN v.lasts IS NULL THEN NULL
        ELSE NOW() + v.lasts
    END
FROM (
        VALUES (
                'pitseriia-nonna',
                'Друга піца за півціни',
                'Діє на всі піци 30 см.',
                '-50%',
                '🍕',
                INTERVAL '10 days'
            ),
            (
                'pitseriia-nonna',
                'Комбо: піца + напій + десерт',
                'Набір на одного за спеціальною ціною.',
                'Комбо',
                '🥤',
                INTERVAL '21 days'
            ),
            (
                'pitseriia-nonna',
                'Бізнес-ланч у будні',
                'З 12:00 до 15:00.',
                '-100 грн',
                '🍝',
                NULL
            ),
            (
                'pitseriia-nonna',
                'Дитяча піца в подарунок',
                'При замовленні від 500 грн.',
                'Подарунок',
                '🎁',
                INTERVAL '6 days'
            ),
            (
                'modnyi-dim',
                'Зимовий розпродаж курток',
                'Знижки на всю колекцію верхнього одягу.',
                '-40%',
                '🧥',
                INTERVAL '25 days'
            ),
            (
                'modnyi-dim',
                'Три речі за ціною двох',
                'Найдешевша річ — безкоштовно.',
                '2+1',
                '👖',
                INTERVAL '12 days'
            ),
            (
                'modnyi-dim',
                'Знижка на взуття',
                'Черевики та кросівки.',
                '-35%',
                '👟',
                INTERVAL '9 days'
            ),
            (
                'modnyi-dim',
                'Шарфи та шапки',
                'Аксесуари зі знижкою.',
                '-20%',
                '🧣',
                INTERVAL '30 hours'
            ),
            (
                'studiia-lira',
                'Манікюр + покриття',
                'Для нових клієнтів.',
                '-30%',
                '💅',
                INTERVAL '14 days'
            ),
            (
                'studiia-lira',
                'Стрижка + укладка',
                'Комбо-послуга з майстром.',
                'Комбо',
                '💇',
                INTERVAL '18 days'
            ),
            (
                'kava-na-teatralnii',
                'Десерт дня до кави',
                'Щодня новий десерт.',
                '-15%',
                '🍰',
                INTERVAL '4 days'
            ),
            (
                'tekhnodim',
                'Навушники в подарунок',
                'До кожного смартфона.',
                'Подарунок',
                '🎧',
                INTERVAL '8 days'
            ),
            (
                'tekhnodim',
                'Знижка на смарт-годинники',
                'Обмежена кількість.',
                '-60%',
                '⌚',
                INTERVAL '5 hours'
            )
    ) AS v(place_slug, title, descr, discount, img, lasts)
    JOIN places p ON p.slug = v.place_slug
WHERE NOT EXISTS (
        SELECT 1
        FROM promotions x
        WHERE x.place_id = p.id
            AND x.title = v.title
    );
-- Демо-статистика для кабінету бізнесу (вимога 121): 60 днів подій (30 + попередні 30 для порівняння) по перевірених закладах.
-- Відвідувачі беруться з пулу 1500 умовних людей, тож «унікальні відвідувачі» виглядають правдоподібно.
-- Додається лише в порожню таблицю, тож повторний запуск seed нічого не дублює.
WITH base AS (
    SELECT pr.id AS promotion_id,
        pr.place_id,
        g.day,
        -- поступове зростання до сьогодні + більше відвідувачів у вихідні
        GREATEST(
            2,
            round(
                4 + random() * 14 + (59 - g.day) * 0.18 + CASE
                    WHEN EXTRACT(
                        ISODOW
                        FROM NOW() - g.day * INTERVAL '1 day'
                    ) IN (6, 7) THEN 6
                    ELSE 0
                END
            )
        )::int AS v
    FROM promotions pr
        JOIN places pl ON pl.id = pr.place_id
        AND pl.is_verified = TRUE
        CROSS JOIN generate_series(0, 59) AS g(day)
    WHERE NOT EXISTS (
            SELECT 1
            FROM promotion_events
        )
),
counts AS (
    SELECT promotion_id,
        place_id,
        day,
        'view' AS t,
        v AS n
    FROM base
    UNION ALL
    SELECT promotion_id,
        place_id,
        day,
        'click',
        round(v * (0.06 + random() * 0.1))::int
    FROM base
    UNION ALL
    SELECT promotion_id,
        place_id,
        day,
        'favorite',
        round(v * (0.02 + random() * 0.05))::int
    FROM base
),
place_days AS (
    SELECT place_id,
        day,
        round(sum(v) * (0.25 + random() * 0.1))::int AS n
    FROM base
    GROUP BY place_id,
        day
)
INSERT INTO promotion_events (
        place_id,
        promotion_id,
        event_type,
        visitor_hash,
        created_at
    )
SELECT c.place_id,
    c.promotion_id,
    c.t,
    md5('demo-visitor-' || floor(random() * 1500)::text),
    CASE
        WHEN c.day = 0 THEN NOW() - random() * INTERVAL '6 hours'
        ELSE date_trunc('day', NOW()) - c.day * INTERVAL '1 day' + INTERVAL '8 hours' + random() * INTERVAL '14 hours'
    END
FROM counts c
    CROSS JOIN LATERAL generate_series(1, c.n)
UNION ALL
SELECT p.place_id,
    NULL,
    'place_view',
    md5('demo-visitor-' || floor(random() * 1500)::text),
    CASE
        WHEN p.day = 0 THEN NOW() - random() * INTERVAL '6 hours'
        ELSE date_trunc('day', NOW()) - p.day * INTERVAL '1 day' + INTERVAL '8 hours' + random() * INTERVAL '14 hours'
    END
FROM place_days p
    CROSS JOIN LATERAL generate_series(1, p.n);
COMMIT;