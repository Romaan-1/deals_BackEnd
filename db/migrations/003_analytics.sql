-- Міграція 003: події для аналітики бізнесу (вимога 121). Безпечно запускати повторно.
--   view       — картку акції побачили в каталозі чи на сторінці закладу
--   click      — натиснули «Забрати»
--   favorite   — додали в обране
--   place_view — відкрили сторінку закладу (promotion_id = NULL)
CREATE TABLE IF NOT EXISTS promotion_events (
    id            BIGSERIAL PRIMARY KEY,
    place_id      INTEGER NOT NULL REFERENCES places(id) ON DELETE CASCADE,
    promotion_id  INTEGER REFERENCES promotions(id) ON DELETE CASCADE,
    event_type    VARCHAR(16) NOT NULL CHECK (event_type IN ('view', 'click', 'favorite', 'place_view')),
    visitor_hash  VARCHAR(64),             -- анонімний ідентифікатор відвідувача (SHA-256), щоб не рахувати повтори
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_events_place_time ON promotion_events (place_id, created_at);
CREATE INDEX IF NOT EXISTS idx_events_promo_time ON promotion_events (promotion_id, created_at);
CREATE INDEX IF NOT EXISTS idx_events_dedup ON promotion_events (visitor_hash, event_type, created_at);
