-- Міграція 004: дати зберігаються разом із часовим поясом. Безпечно запускати повторно.
-- Раніше стовпці були TIMESTAMP (без поясу): на сервері з UTC (Render, Neon) терміни акцій
-- зсувалися б на 2–3 години. Наявні значення вважаємо київським часом.
DO $$
DECLARE
    col RECORD;
BEGIN
    FOR col IN
        SELECT c.table_name, c.column_name
        FROM information_schema.columns c
        JOIN information_schema.tables t
          ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
        WHERE c.table_schema = 'public'
          AND c.data_type = 'timestamp without time zone'
    LOOP
        EXECUTE format(
            'ALTER TABLE %I ALTER COLUMN %I TYPE TIMESTAMPTZ USING %I AT TIME ZONE ''Europe/Kiev''',
            col.table_name, col.column_name, col.column_name
        );
    END LOOP;
END $$;
