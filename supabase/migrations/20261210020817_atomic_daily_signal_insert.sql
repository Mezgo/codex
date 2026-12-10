create or replace function public.insert_daily_signals_atomic(p_run jsonb, p_signals jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  new_run_id uuid;
  item jsonb;
  signal_row jsonb;
  source_row jsonb;
  lock_key text;
  signal_count integer := 0;
  skipped_count integer := 0;
  source_count integer := 0;
  seen_ids text[] := '{}';
  seen_urls text[] := '{}';
begin
  -- Serialize matching runs, IDs and URLs in a single stable order.
  for lock_key in
    select distinct key from (
      select 'id:' || (value->'row'->>'id') as key from jsonb_array_elements(p_signals)
      union all
      select 'url:' || (value->'row'->>'source_url') as key from jsonb_array_elements(p_signals)
      union all
      select 'run:' || (p_run->>'run_date') || ':' || (p_run->>'prompt') as key
    ) keys
    order by 1
  loop
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(lock_key, 0));
  end loop;

  select id into new_run_id from public.daily_runs
    where run_date = (p_run->>'run_date')::date and prompt = p_run->>'prompt';
  if found then
    return jsonb_build_object('runId', new_run_id, 'signalsInserted', 0,
      'signalsUpdated', 0, 'signalsSkipped', jsonb_array_length(p_signals),
      'sourcesInserted', 0, 'executionAlreadyExists', true);
  end if;

  for item in select value from jsonb_array_elements(p_signals) loop
    signal_row := item->'row';
    if (signal_row->>'id') = any(seen_ids) or (signal_row->>'source_url') = any(seen_urls) then
      skipped_count := skipped_count + 1;
      continue;
    end if;
    if exists (select 1 from public.signals
        where signals.id = signal_row->>'id' or signals.source_url = signal_row->>'source_url') then
      skipped_count := skipped_count + 1;
      continue;
    end if;
    seen_ids := array_append(seen_ids, signal_row->>'id');
    seen_urls := array_append(seen_urls, signal_row->>'source_url');
    if new_run_id is null then
      insert into public.daily_runs (run_date, prompt, language, topics, generated_at, source_mode)
      values ((p_run->>'run_date')::date, p_run->>'prompt', p_run->>'language',
        array(select jsonb_array_elements_text(p_run->'topics')),
        (p_run->>'generated_at')::timestamptz, p_run->>'source_mode')
      returning id into new_run_id;
    end if;
    insert into public.signals (id, run_id, title, source_name, source_url,
      published_at, evidence, impact_level, impact_summary, action, status, tags, payload)
    values (signal_row->>'id', new_run_id, signal_row->>'title', signal_row->>'source_name',
      signal_row->>'source_url', (signal_row->>'published_at')::date, signal_row->>'evidence',
      signal_row->>'impact_level', signal_row->>'impact_summary', signal_row->>'action',
      signal_row->>'status', array(select jsonb_array_elements_text(signal_row->'tags')),
      signal_row->'payload');
    signal_count := signal_count + 1;

    for source_row in select value from jsonb_array_elements(item->'sources') loop
      insert into public.signal_sources (signal_id, name, url, source_type, published_at, note)
      values (signal_row->>'id', source_row->>'name', source_row->>'url',
        source_row->>'source_type', (source_row->>'published_at')::date, source_row->>'note');
      source_count := source_count + 1;
    end loop;
  end loop;

  return jsonb_build_object('runId', new_run_id, 'signalsInserted', signal_count,
    'signalsUpdated', 0, 'signalsSkipped', skipped_count, 'sourcesInserted', source_count,
    'executionAlreadyExists', false);
end;
$$;

revoke all on function public.insert_daily_signals_atomic(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.insert_daily_signals_atomic(jsonb, jsonb) to service_role;

create index if not exists signals_source_url_idx on public.signals (source_url);
