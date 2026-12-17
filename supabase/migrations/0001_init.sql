create extension if not exists citext;

create type touch_kind as enum ('pay', 'release');
create type touch_status as enum ('armed', 'touched', 'done', 'expired');
create type deal_status as enum (
  'draft', 'locking', 'locked', 'approving', 'releasing', 'released',
  'refunding', 'refunded', 'cancelled'
);
create type payment_status as enum ('pending', 'success', 'failed');

create table profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  handle citext unique not null check (handle ~ '^[a-z0-9_]{3,20}$'),
  name text not null check (char_length(name) between 1 and 40),
  public_key text unique not null check (public_key ~ '^G[A-Z2-7]{55}$'),
  currency text not null default 'USD',
  test_funds_at timestamptz,
  created_at timestamptz not null default now()
);

create table link_challenges (
  user_id uuid primary key references auth.users (id) on delete cascade,
  nonce text not null,
  expires_at timestamptz not null
);

create table deals (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  title text not null check (char_length(title) between 1 and 60),
  seller_id uuid not null references profiles (id),
  payer_id uuid references profiles (id),
  collector_id uuid references profiles (id),
  seller_name text not null,
  payer_name text,
  collector_name text,
  price_amount numeric(18, 2) not null check (price_amount > 0),
  price_currency text not null,
  usdc_amount numeric(18, 2) check (usdc_amount > 0),
  rate numeric(24, 14),
  rate_at timestamptz,
  meet_by timestamptz not null,
  status deal_status not null default 'draft',
  contract_id text,
  lock_tx text,
  approve_tx text,
  release_tx text,
  refund_tx text,
  failure text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (payer_id is null or payer_id <> seller_id),
  check (collector_id is null or collector_id <> seller_id)
);

create table touch_sessions (
  id text primary key check (id ~ '^[0-9a-f]{32}$'),
  owner_id uuid not null references profiles (id),
  kind touch_kind not null,
  deal_id uuid references deals (id),
  amount numeric(20, 7) check (amount > 0), -- USDC
  status touch_status not null default 'armed',
  touched_by uuid references profiles (id),
  touched_name text, -- the receiver cannot read the other profile
  touched_at timestamptz,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  check ((kind = 'release') = (deal_id is not null))
);

create table payments (
  id uuid primary key default gen_random_uuid(),
  session_id text unique not null references touch_sessions (id),
  from_id uuid not null references profiles (id),
  to_id uuid not null references profiles (id),
  from_name text not null,
  to_name text not null,
  amount numeric(20, 7) not null check (amount > 0), -- USDC
  tx_hash text unique not null,
  status payment_status not null default 'pending',
  created_at timestamptz not null default now()
);

-- Unsigned transactions the server built. A signed one is accepted only if its hash is here.
-- expires_at is the transaction's own expiry. Until then it can still land.
create table prepared_txs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles (id),
  purpose text not null check (purpose in ('lock', 'approve')),
  deal_id uuid not null references deals (id),
  session_id text references touch_sessions (id),
  tx_hash text unique not null,
  unsigned_xdr text not null,
  used_at timestamptz,
  expires_at timestamptz not null
);

create index on deals (seller_id);
create index on deals (payer_id);
create index on deals (collector_id);
create index on payments (from_id, created_at desc);
create index on payments (to_id, created_at desc);

-- One winner per touch, even if two requests race.
create function claim_touch(p_session text, p_user uuid)
returns setof touch_sessions language sql security definer set search_path = public as $$
  update touch_sessions
     set status = 'touched', touched_by = p_user, touched_at = now(),
         touched_name = (select name from profiles where id = p_user)
   where id = p_session and status = 'armed' and expires_at > now() and owner_id <> p_user
  returning *;
$$;

-- Moves a deal only from an allowed state. Returns no row when someone else got there first.
create function move_deal(p_deal uuid, p_from deal_status[], p_to deal_status)
returns setof deals language sql security definer set search_path = public as $$
  update deals set status = p_to, updated_at = now()
   where id = p_deal and status = any (p_from)
  returning *;
$$;
revoke execute on function claim_touch, move_deal from public, anon, authenticated;
grant execute on function claim_touch, move_deal to service_role;

-- Clients read their own rows and never write. Every write goes through the API function.
alter table profiles enable row level security;
alter table link_challenges enable row level security;
alter table deals enable row level security;
alter table touch_sessions enable row level security;
alter table payments enable row level security;
alter table prepared_txs enable row level security;

create policy own_profile on profiles for select to authenticated using (id = (select auth.uid()));
create policy own_deals on deals for select to authenticated
  using ((select auth.uid()) in (seller_id, payer_id, collector_id));
create policy own_touches on touch_sessions for select to authenticated
  using ((select auth.uid()) in (owner_id, touched_by));
create policy own_payments on payments for select to authenticated
  using ((select auth.uid()) in (from_id, to_id));

alter publication supabase_realtime add table deals, touch_sessions, payments;
