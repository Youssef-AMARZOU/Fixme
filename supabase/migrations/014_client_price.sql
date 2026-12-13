-- 014_client_price.sql
--
-- Optional price the CLIENT proposes when posting a repair request.
--
--   * NULL  -> no idea of the price: technicians set it in their offer.
--   * > 0   -> the client's proposal: a technician either accepts it
--              (offer price = client_price) or asks more (offer price >
--              client_price). An offer below it is refused by the API and
--              by the trigger below.
--
-- Run in the Supabase SQL Editor after 013. Safe to re-run.

alter table public.repair_requests
  add column if not exists client_price numeric(10, 2)
    check (client_price is null or (client_price > 0 and client_price <= 1000000));

comment on column public.repair_requests.client_price is
  'Optional price (MAD) proposed by the client; offers must be >= this value.';

-- Database-level guard, so the rule holds even if the API is bypassed.
create or replace function public.check_offer_meets_client_price()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_client_price numeric(10, 2);
begin
  select client_price into v_client_price
  from public.repair_requests
  where id = new.request_id;

  if v_client_price is not null and new.price < v_client_price then
    raise exception 'Offer price must be at least the client''s price (% MAD)', v_client_price
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists offers_meet_client_price on public.offers;
create trigger offers_meet_client_price
  before insert or update of price on public.offers
  for each row execute function public.check_offer_meets_client_price();

-- VERIFY (expect one row each):
-- select column_name, data_type from information_schema.columns
--   where table_schema = 'public' and table_name = 'repair_requests' and column_name = 'client_price';
-- select tgname from pg_trigger where tgname = 'offers_meet_client_price';
