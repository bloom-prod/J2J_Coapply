-- Per-table fingerprint of every pre-existing (0006-era) column: row count + md5 of all rows in a stable order.
-- Output: table | rows | md5. Only columns that exist at the 0006 schema are hashed (listed per table below via a temp view).
\pset tuples_only on
\pset format unaligned
\pset fieldsep ' | '
SELECT t.table_name,
       (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I', t.table_name), false, true, '')))[1]::text AS rows,
       (xpath('/row/h/text()', query_to_xml(format(
          'select coalesce(md5(string_agg(r::text, %L order by r::text)), %L) as h from (select %s from %I) r',
          E'\n', 'empty',
          (select string_agg(quote_ident(c.column_name), ',' order by c.ordinal_position)
             from information_schema.columns c
            where c.table_schema='public' and c.table_name=t.table_name
              and (c.table_name, c.column_name) not in (
                ('applications','description'),('applications','created_via'),('applications','last_edited_via'),
                ('application_user_status','changed_via'),('users','coach_tone'),('users','digest_email'),
                ('daily_roasts','tone'))),
          t.table_name), false, true, '')))[1]::text AS md5
  FROM information_schema.tables t
 WHERE t.table_schema='public' AND t.table_type='BASE TABLE'
   AND t.table_name NOT IN ('discover_dismissals','agent_tokens','agent_idempotency','oauth_clients','oauth_codes','oauth_refresh_tokens')
 ORDER BY 1;
