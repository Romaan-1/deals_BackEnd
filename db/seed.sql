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

INSERT INTO users (email, password_hash, full_name, role) VALUES
    ('admin@promohub.ua',    '$2b$10$o.FBhvvofhmUSRc6mqtNCeMMVp1TaKYJJj4crPA3ID7dXuInTWYd.', 'Адміністратор PromoHUB', 'admin'),
    ('merchant@promohub.ua', '$2b$10$o.FBhvvofhmUSRc6mqtNCeMMVp1TaKYJJj4crPA3ID7dXuInTWYd.', 'Тестовий Мерчант',       'merchant'),
    ('user@promohub.ua',     '$2b$10$o.FBhvvofhmUSRc6mqtNCeMMVp1TaKYJJj4crPA3ID7dXuInTWYd.', 'Тестовий Користувач',    'user')
ON CONFLICT (email) DO NOTHING;

INSERT INTO regions (name, slug) VALUES
    ('Київ', 'kyiv'),
    ('Львів', 'lviv'),
    ('Івано-Франківськ', 'ivano-frankivsk'),
    ('Коломия', 'kolomyia'),
    ('Одеса', 'odesa'),
    ('Харків', 'kharkiv')
ON CONFLICT (slug) DO NOTHING;

INSERT INTO categories (name, slug, icon) VALUES
    ('Кав''ярні та кафе',   'kavyarni-ta-kafe',   '☕'),
    ('Ресторани та піца',   'restorany-ta-pitsa', '🍕'),
    ('Супермаркети',        'supermarkety',       '🛒'),
    ('Електроніка',         'elektronika',        '💻'),
    ('Шопінг та одяг',      'shopinh-ta-odyah',   '👕'),
    ('Краса та здоров''я',  'krasa-ta-zdorovya',  '💄')
ON CONFLICT (slug) DO NOTHING;

-- Два перевірені заклади і один на модерації
INSERT INTO places (merchant_id, category_id, region_id, name, slug, address, logo_url, working_hours, phone, is_verified)
SELECT u.id, c.id, r.id, v.name, v.slug, v.address, v.logo, v.hours, v.phone, v.verified
FROM (VALUES
    ('kavyarni-ta-kafe', 'kolomyia', 'Кава на Театральній', 'kava-na-teatralnii', 'вул. Театральна, 12', '☕', 'Пн–Нд 08:00–21:00', '+380 67 000 00 01', TRUE),
    ('elektronika',      'lviv',     'ТехноДім',            'tekhnodim',          'просп. Свободи, 5',   '💻', 'Пн–Нд 10:00–20:00', '+380 67 000 00 02', TRUE),
    ('supermarkety',     'kolomyia', 'Свіжий Маркет',       'svizhyi-market',     'вул. Франка, 3',     '🛒', 'Щодня 07:00–23:00', '+380 67 000 00 03', FALSE)
) AS v(cat, reg, name, slug, address, logo, hours, phone, verified)
JOIN categories c ON c.slug = v.cat
JOIN regions r ON r.slug = v.reg
JOIN users u ON u.email = 'merchant@promohub.ua'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO promotions (place_id, title, description, discount_value, image_url, end_date)
SELECT p.id, v.title, v.descr, v.discount, v.img, NOW() + v.lasts
FROM (VALUES
    ('kava-na-teatralnii', '1+1 на капучино до 11:00',      'Друга чашка в подарунок щоранку.',          '1+1',  '☕', INTERVAL '7 days'),
    ('kava-na-teatralnii', 'Круасан за півціни до кави',    'Діє на всі круасани з будь-яким напоєм.',   '-50%', '🥐', INTERVAL '20 hours'),
    ('tekhnodim',          'Знижка на ноутбуки',            'Вибрані моделі ноутбуків зі знижкою.',      '-25%', '💻', INTERVAL '14 days'),
    ('svizhyi-market',     'Фрукти за суперціною',          'Ця акція з''явиться після модерації закладу.', '-30%', '🍎', INTERVAL '5 days')
) AS v(place_slug, title, descr, discount, img, lasts)
JOIN places p ON p.slug = v.place_slug
WHERE NOT EXISTS (SELECT 1 FROM promotions x WHERE x.place_id = p.id AND x.title = v.title);

COMMIT;
