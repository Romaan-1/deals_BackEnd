-- =====================================================================
-- PromoHUB — міграція для ВЖЕ ІСНУЮЧОЇ бази.
-- Приводить її до db/schema.sql: додає відсутні колонки, прибирає
-- фейковий рейтинг 4.5, додає унікальні індекси. Дані не видаляє.
-- Скрипт можна запускати повторно.
--
-- Запуск:  psql -U postgres -d <ваша_база> -f db/migrations/001_cleanup.sql
-- Порада: перед запуском зробіть копію:  pg_dump -U postgres <база> > backup.sql
-- =====================================================================

BEGIN;

-- ---------- users ----------
ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_token VARCHAR(128);
ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_token_expires TIMESTAMP;
ALTER TABLE users ADD COLUMN IF NOT EXISTS created_at TIMESTAMP NOT NULL DEFAULT NOW();

-- ---------- places ----------
ALTER TABLE places ADD COLUMN IF NOT EXISTS merchant_id INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE places ADD COLUMN IF NOT EXISTS working_hours VARCHAR(120);
ALTER TABLE places ADD COLUMN IF NOT EXISTS phone VARCHAR(60);
ALTER TABLE places ADD COLUMN IF NOT EXISTS created_at TIMESTAMP NOT NULL DEFAULT NOW();

-- Якщо десь з'явилась колонка owner_id (старий код), переносимо власника в merchant_id
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_name = 'places' AND column_name = 'owner_id') THEN
        EXECUTE 'UPDATE places SET merchant_id = owner_id WHERE merchant_id IS NULL AND owner_id IS NOT NULL';
    END IF;
END $$;

-- Рейтинг: без значення за замовчуванням, NULL = «ще немає відгуків»
ALTER TABLE places ALTER COLUMN rating DROP DEFAULT;
ALTER TABLE places ALTER COLUMN rating DROP NOT NULL;
UPDATE places p
SET rating = sub.avg_rating
FROM (
    SELECT pl.id, ROUND(AVG(r.rating)::numeric, 1) AS avg_rating
    FROM places pl
    LEFT JOIN reviews r ON r.place_id = pl.id
    GROUP BY pl.id
) sub
WHERE p.id = sub.id;

-- ---------- promotions ----------
ALTER TABLE promotions ADD COLUMN IF NOT EXISTS end_date TIMESTAMP;
ALTER TABLE promotions ADD COLUMN IF NOT EXISTS start_date TIMESTAMP NOT NULL DEFAULT NOW();
ALTER TABLE promotions ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE promotions ADD COLUMN IF NOT EXISTS link_url TEXT;
ALTER TABLE promotions ADD COLUMN IF NOT EXISTS image_url TEXT DEFAULT '';
ALTER TABLE promotions ADD COLUMN IF NOT EXISTS created_at TIMESTAMP NOT NULL DEFAULT NOW();
UPDATE promotions SET is_active = TRUE WHERE is_active IS NULL;

-- ---------- Унікальні обмеження (пропускаються, якщо вже є дублікати) ----------
DO $$
BEGIN
    BEGIN
        CREATE UNIQUE INDEX IF NOT EXISTS uq_categories_slug ON categories (slug);
    EXCEPTION WHEN unique_violation THEN
        RAISE NOTICE 'categories.slug має дублікати — індекс не створено, приберіть дублі вручну';
    END;
    BEGIN
        CREATE UNIQUE INDEX IF NOT EXISTS uq_regions_slug ON regions (slug);
    EXCEPTION WHEN unique_violation THEN
        RAISE NOTICE 'regions.slug має дублікати — індекс не створено';
    END;
    BEGIN
        CREATE UNIQUE INDEX IF NOT EXISTS uq_places_slug ON places (slug);
    EXCEPTION WHEN unique_violation THEN
        RAISE NOTICE 'places.slug має дублікати — індекс не створено';
    END;
    BEGIN
        CREATE UNIQUE INDEX IF NOT EXISTS uq_favorites_user_promo ON favorites (user_id, promotion_id);
    EXCEPTION WHEN unique_violation THEN
        RAISE NOTICE 'favorites має дублікати — індекс не створено';
    END;
    BEGIN
        CREATE UNIQUE INDEX IF NOT EXISTS uq_reviews_place_user ON reviews (place_id, user_id);
    EXCEPTION WHEN unique_violation THEN
        RAISE NOTICE 'reviews має дублікати — індекс не створено';
    END;
END $$;

-- ---------- Індекси ----------
CREATE INDEX IF NOT EXISTS idx_places_region    ON places (region_id);
CREATE INDEX IF NOT EXISTS idx_places_category  ON places (category_id);
CREATE INDEX IF NOT EXISTS idx_places_merchant  ON places (merchant_id);
CREATE INDEX IF NOT EXISTS idx_places_verified  ON places (is_verified);
CREATE INDEX IF NOT EXISTS idx_promotions_place ON promotions (place_id);
CREATE INDEX IF NOT EXISTS idx_promotions_end   ON promotions (end_date);
CREATE INDEX IF NOT EXISTS idx_reviews_place    ON reviews (place_id);
CREATE INDEX IF NOT EXISTS idx_favorites_user   ON favorites (user_id);

COMMIT;

-- ---------- Дублікати категорій ----------
-- Схожі за змістом категорії (напр. «Кафе та ресторани» і «Кав'ярні та кафе»)
-- автоматично не об'єднуються. Щоб злити категорію 7 у категорію 1:
--   UPDATE places SET category_id = 1 WHERE category_id = 7;
--   DELETE FROM categories WHERE id = 7;
-- Подивитись список:  SELECT id, name, slug FROM categories ORDER BY name;
