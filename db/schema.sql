-- =====================================================================
-- PromoHUB — схема бази даних (PostgreSQL 13+)
-- Створює всі таблиці з нуля. Для вже існуючої бази використовуйте
-- db/migrations/001_cleanup.sql — він нічого не видаляє.
--
-- Запуск:  psql -U postgres -d promo -f db/schema.sql
-- Тестові дані: psql -U postgres -d promo -f db/seed.sql
-- =====================================================================
BEGIN;
-- ---------- Користувачі ----------
CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    email VARCHAR(255) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    full_name VARCHAR(150) NOT NULL,
    role VARCHAR(20) NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'merchant', 'admin')),
    reset_token VARCHAR(128),
    reset_token_expires TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- ---------- Міста ----------
CREATE TABLE IF NOT EXISTS regions (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    slug VARCHAR(120) NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- ---------- Категорії ----------
CREATE TABLE IF NOT EXISTS categories (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    slug VARCHAR(120) NOT NULL UNIQUE,
    icon VARCHAR(16) DEFAULT '🏷️',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- ---------- Заклади ----------
-- merchant_id — власник закладу (users.id з роллю merchant або admin).
-- Новий заклад потрапляє на модерацію: is_verified = FALSE.
-- rating = NULL, поки немає жодного відгуку (фронтенд показує «Новий»).
CREATE TABLE IF NOT EXISTS places (
    id SERIAL PRIMARY KEY,
    merchant_id INTEGER REFERENCES users(id) ON DELETE
    SET NULL,
        category_id INTEGER REFERENCES categories(id) ON DELETE
    SET NULL,
        region_id INTEGER REFERENCES regions(id) ON DELETE
    SET NULL,
        name VARCHAR(150) NOT NULL,
        slug VARCHAR(180) NOT NULL UNIQUE,
        address VARCHAR(255) NOT NULL,
        logo_url TEXT DEFAULT '🏬',
        working_hours VARCHAR(120),
        phone VARCHAR(60),
        rating NUMERIC(2, 1) CHECK (
            rating IS NULL
            OR rating BETWEEN 1 AND 5
        ),
        is_verified BOOLEAN NOT NULL DEFAULT FALSE,
        rejection_reason TEXT,
        -- причина відхилення адміном (NULL = на модерації або перевірений)
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- ---------- Акції ----------
-- Акція «активна», якщо is_active = TRUE, is_hidden = FALSE і end_date ще не минула (або NULL).
CREATE TABLE IF NOT EXISTS promotions (
    id SERIAL PRIMARY KEY,
    place_id INTEGER NOT NULL REFERENCES places(id) ON DELETE CASCADE,
    title VARCHAR(200) NOT NULL,
    description TEXT DEFAULT '',
    discount_value VARCHAR(50) NOT NULL,
    image_url TEXT DEFAULT '',
    link_url TEXT,
    start_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    end_date TIMESTAMPTZ,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    is_hidden BOOLEAN NOT NULL DEFAULT FALSE,
    -- приховано адміністратором
    hidden_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- ---------- Обране ----------
CREATE TABLE IF NOT EXISTS favorites (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    promotion_id INTEGER NOT NULL REFERENCES promotions(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, promotion_id)
);
-- ---------- Відгуки ----------
CREATE TABLE IF NOT EXISTS reviews (
    id SERIAL PRIMARY KEY,
    place_id INTEGER NOT NULL REFERENCES places(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    rating SMALLINT NOT NULL CHECK (
        rating BETWEEN 1 AND 5
    ),
    comment TEXT DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (place_id, user_id)
);
-- ---------- Індекси для фільтрів каталогу ----------
CREATE INDEX IF NOT EXISTS idx_places_region ON places (region_id);
CREATE INDEX IF NOT EXISTS idx_places_category ON places (category_id);
CREATE INDEX IF NOT EXISTS idx_places_merchant ON places (merchant_id);
CREATE INDEX IF NOT EXISTS idx_places_verified ON places (is_verified);
CREATE INDEX IF NOT EXISTS idx_promotions_place ON promotions (place_id);
CREATE INDEX IF NOT EXISTS idx_promotions_end ON promotions (end_date);
CREATE INDEX IF NOT EXISTS idx_reviews_place ON reviews (place_id);
CREATE INDEX IF NOT EXISTS idx_favorites_user ON favorites (user_id);
COMMIT;
-- ---------- Аналітика (вимога 121) ----------
--   view       — картку акції побачили в каталозі чи на сторінці закладу
--   click      — натиснули «Забрати»
--   favorite   — додали в обране
--   place_view — відкрили сторінку закладу (promotion_id = NULL)
CREATE TABLE IF NOT EXISTS promotion_events (
    id BIGSERIAL PRIMARY KEY,
    place_id INTEGER NOT NULL REFERENCES places(id) ON DELETE CASCADE,
    promotion_id INTEGER REFERENCES promotions(id) ON DELETE CASCADE,
    event_type VARCHAR(16) NOT NULL CHECK (
        event_type IN ('view', 'click', 'favorite', 'place_view')
    ),
    visitor_hash VARCHAR(64),
    -- анонімний ідентифікатор відвідувача (SHA-256), щоб не рахувати повтори
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_events_place_time ON promotion_events (place_id, created_at);
CREATE INDEX IF NOT EXISTS idx_events_promo_time ON promotion_events (promotion_id, created_at);
CREATE INDEX IF NOT EXISTS idx_events_dedup ON promotion_events (visitor_hash, event_type, created_at);