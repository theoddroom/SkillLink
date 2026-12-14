create table if not exists public.app_settings (
  key   text primary key,
  value text not null
);

insert into public.app_settings (key, value) values
  ('platform_fee',         '0.05'),
  ('low_rating_max',       '2'),
  ('low_rating_remove_at', '5')
on conflict (key) do nothing;





create table if not exists public.categories (
  name           text primary key,
  sort_order     int  not null,
  blurb          text not null,
  default_skills text[] not null default '{}'
);

insert into public.categories (name, sort_order, blurb, default_skills) values
  ('Home & Repair',         1, 'On-site repair, installation and maintenance for your home.',               array['Troubleshooting','Installation','Maintenance']),
  ('Technology',            2, 'Remote or in-person help with devices, software and setup.',                array['Diagnostics','Setup','Data safety']),
  ('Automotive',            3, 'Cleaning, tune-ups and basic upkeep for cars and motorcycles.',             array['Detailing','Engine care','Inspection']),
  ('Cleaning',              4, 'Thorough cleaning with supplies and equipment included.',                   array['Deep cleaning','Sanitizing','Appliance care']),
  ('Beauty & Wellness',     5, 'Personal grooming and relaxation services at your home.',                   array['Grooming','Massage','Hygiene']),
  ('Education',             6, 'One-on-one lessons paced to the student''s level.',                         array['Lesson planning','Review','Exam prep']),
  ('Creative',              7, 'Design and photo work delivered as final files.',                           array['Concept','Editing','Delivery']),
  ('Construction',          8, 'Skilled labor for building and repair work.',                               array['Masonry','Roofing','Site safety']),
  ('Delivery & Moving',     9, 'Careful transport of items and household goods.',                           array['Loading','Transport','Handling']),
  ('Professional Services',10, 'Accurate paperwork and advice for individuals and small businesses.',       array['Records','Compliance','Review'])
on conflict (name) do update
  set sort_order = excluded.sort_order, blurb = excluded.blurb, default_skills = excluded.default_skills;





create table if not exists public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  email      text not null,
  name       text not null default '',
  age        int  check (age is null or age between 1 and 120),
  contact    text not null default '',
  location   text not null default '',
  bio        text not null default '' check (char_length(bio) <= 200),
  avatar_url text,
  is_admin   boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists profiles_email_lower_key on public.profiles (lower(email));

create table if not exists public.providers (
  user_id      uuid primary key references public.profiles (id) on delete cascade,
  full_name    text not null check (char_length(btrim(full_name)) > 0),
  contact      text not null,
  email        text not null,
  availability text not null default 'Weekdays' check (availability in ('Weekdays','Weekends','Every day')),
  address      text not null default '',
  city         text not null default '',
  province     text not null default '',
  lat          double precision check (lat between -90 and 90),
  lng          double precision check (lng between -180 and 180),
  about        text not null default '' check (char_length(about) <= 2000),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);








create table if not exists public.services (
  id                bigint generated always as identity primary key,
  provider_id       uuid not null references public.providers (user_id) on delete cascade,
  name              text not null check (char_length(btrim(name)) between 2 and 120),
  category          text not null references public.categories (name) on update cascade,
  price             numeric(12,2) not null check (price >= 0 and price <= 10000000),
  unit              text not null check (unit in ('per hour','per day','per job')),
  description       text not null check (char_length(btrim(description)) between 1 and 2000),
  skills            text[] not null default '{}',
  status            text not null default 'active' check (status in ('active','removed','deleted')),
  rating_avg        numeric(4,2) not null default 0,
  rating_count      int not null default 0,
  removed_at        timestamptz,
  removed_by        uuid references public.profiles (id) on delete set null,
  removed_low_count int,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists services_listing_idx  on public.services (status, category);
create index if not exists services_provider_idx on public.services (provider_id);

create table if not exists public.service_requests (
  id          bigint generated always as identity primary key,
  user_id     uuid references public.profiles (id) on delete set null,
  name        text not null check (char_length(btrim(name)) between 2 and 120),
  category    text not null references public.categories (name) on update cascade,
  budget      int  not null default 0 check (budget >= 0),
  location    text not null check (char_length(btrim(location)) > 0),
  description text not null default '',
  notified_at timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists service_requests_created_idx on public.service_requests (created_at desc);

create table if not exists public.cart_items (
  user_id    uuid   not null references public.profiles (id) on delete cascade,
  service_id bigint not null references public.services (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, service_id)
);







create table if not exists public.bookings (
  id             uuid primary key default gen_random_uuid(),
  ref            text not null unique,
  customer_id    uuid references public.profiles (id) on delete set null,
  customer_name  text not null default '',
  service_id     bigint references public.services (id) on delete set null,
  service_name   text not null,
  category       text not null,
  provider_id    uuid references public.providers (user_id) on delete set null,
  provider_name  text not null,
  unit           text not null,
  unit_price     numeric(12,2) not null,
  qty            int  not null default 1 check (qty between 1 and 30),
  status         text not null default 'Ongoing' check (status in ('Ongoing','Completed','Cancelled')),
  location       text not null,
  dest_lat       double precision check (dest_lat between -90 and 90),
  dest_lng       double precision check (dest_lng between -180 and 180),
  scheduled_at   timestamptz not null,
  when_label     text not null,
  pay_method     text not null check (pay_method in ('gcash','maya','card','cash')),
  card_last4     text check (card_last4 is null or card_last4 ~ '^[0-9]{4}$'),
  subtotal       numeric(14,2) not null,
  fee            numeric(14,2) not null,
  total          numeric(14,2) not null,
  pay_status     text not null check (pay_status in ('held','released','due-cash','paid-cash','refunded','void')),
  on_the_way_at  timestamptz,
  arrived_at     timestamptz,
  completed_at   timestamptz,
  cancelled_at   timestamptz,
  created_at     timestamptz not null default now()
);
create index if not exists bookings_customer_idx on public.bookings (customer_id, created_at desc);
create index if not exists bookings_provider_idx on public.bookings (provider_id, created_at desc);
create index if not exists bookings_service_idx  on public.bookings (service_id);

create table if not exists public.booking_locations (
  id         bigint generated always as identity primary key,
  booking_id uuid not null references public.bookings (id) on delete cascade,
  lat        double precision not null check (lat between -90 and 90),
  lng        double precision not null check (lng between -180 and 180),
  speed      real not null default 0 check (speed >= 0 and speed <= 250),
  created_at timestamptz not null default now()
);
create index if not exists booking_locations_idx on public.booking_locations (booking_id, id desc);





create table if not exists public.reviews (
  id           bigint generated always as identity primary key,
  service_id   bigint not null references public.services (id) on delete cascade,
  booking_id   uuid unique references public.bookings (id) on delete set null,
  author_id    uuid references public.profiles (id) on delete set null,
  author_name  text not null,
  stars        smallint not null check (stars between 0 and 5),
  comment      text check (comment is null or char_length(btrim(comment)) between 1 and 2000),
  images       text[] not null default '{}' check (cardinality(images) <= 4),
  reply        text check (reply is null or char_length(btrim(reply)) between 1 and 1000),
  reply_at     timestamptz,
  commented_at timestamptz,
  created_at   timestamptz not null default now()
);
create index if not exists reviews_service_idx on public.reviews (service_id, stars);

create table if not exists public.reports (
  id            bigint generated always as identity primary key,
  booking_id    uuid not null unique references public.bookings (id) on delete cascade,
  reporter_id   uuid references public.profiles (id) on delete set null,
  reporter_name text not null,
  provider_id   uuid references public.providers (user_id) on delete set null,
  provider_name text not null,
  service_name  text not null,
  reason        text not null check (reason in (
                  'Did not show up','Unsafe behavior','Asked for extra or off-app payment',
                  'Poor quality of work','Rude or disrespectful','Damaged or took property',
                  'Fake or misleading profile','Other')),
  details       text not null check (char_length(btrim(details)) between 20 and 500),
  evidence      text[] not null check (cardinality(evidence) between 1 and 4),
  status        text not null default 'open' check (status in ('open','resolved')),
  resolved_at   timestamptz,
  resolved_by   uuid references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now()
);
create index if not exists reports_provider_idx on public.reports (provider_id, status);





create table if not exists public.notifications (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  title      text not null,
  message    text not null,
  icon       text not null default 'bell',
  unread     boolean not null default true,
  ref        text,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);

create table if not exists public.conversations (
  id              uuid primary key default gen_random_uuid(),
  user_a          uuid not null references public.profiles (id) on delete cascade,
  user_b          uuid not null references public.profiles (id) on delete cascade,
  last_message_at timestamptz not null default now(),
  created_at      timestamptz not null default now(),
  check (user_a < user_b),
  unique (user_a, user_b)
);

create table if not exists public.messages (
  id              bigint generated always as identity primary key,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender_id       uuid not null references public.profiles (id) on delete cascade,
  body            text not null check (char_length(btrim(body)) between 1 and 2000),
  read_at         timestamptz,
  created_at      timestamptz not null default now()
);
create index if not exists messages_conv_idx on public.messages (conversation_id, id);





create table if not exists public.provider_warnings (
  id          bigint generated always as identity primary key,
  provider_id uuid not null references public.providers (user_id) on delete cascade,
  reason      text not null,
  message     text not null default '' check (char_length(message) <= 300),
  admin_id    uuid references public.profiles (id) on delete set null,
  admin_email text not null,
  created_at  timestamptz not null default now()
);
create index if not exists provider_warnings_idx on public.provider_warnings (provider_id);

create table if not exists public.admin_log (
  id          bigint generated always as identity primary key,
  admin_id    uuid references public.profiles (id) on delete set null,
  admin_email text not null default '',
  message     text not null,
  created_at  timestamptz not null default now()
);
create index if not exists admin_log_idx on public.admin_log (created_at desc);







create or replace function public.sl_err(p_code text, p_msg text) returns void
language plpgsql as $$
begin
  raise exception 'SL:%:%', p_code, p_msg using errcode = 'P0001';
end $$;

create or replace function public.sl_setting(p_key text, p_default numeric) returns numeric
language sql stable as $$
  select coalesce((select value::numeric from public.app_settings where key = p_key), p_default)
$$;


create or replace function public.sl_norm(t text) returns text
language sql immutable as $$
  select lower(regexp_replace(btrim(coalesce(t, '')), '\s+', ' ', 'g'))
$$;


create or replace function public.sl_stems(t text) returns text[]
language sql immutable as $$
  select coalesce(array_agg(distinct left(w, 5)), '{}')
  from regexp_split_to_table(lower(coalesce(t, '')), '[^a-z]+') as w
  where length(w) > 2 and w not in ('repair', 'work', 'service', 'services', 'home', 'house', 'and', 'the')
$$;


create or replace function public.sl_name_from_email(p_email text) returns text
language sql immutable as $$
  select coalesce(string_agg(upper(left(w.word, 1)) || substr(w.word, 2), ' ' order by w.n), '')
  from unnest(string_to_array(
         btrim(regexp_replace(split_part(coalesce(p_email, ''), '@', 1), '[._-]+', ' ', 'g')), ' '
       )) with ordinality as w(word, n)
  where w.word <> ''
$$;


create or replace function public.sl_meters(lat1 double precision, lng1 double precision,
                                            lat2 double precision, lng2 double precision)
returns double precision language sql immutable as $$
  select 2 * 6371000 * asin(least(1, sqrt(
           power(sin(radians(lat2 - lat1) / 2), 2) +
           cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2))))
$$;

create or replace function public.sl_touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch before update on public.profiles
  for each row execute function public.sl_touch_updated_at();
drop trigger if exists providers_touch on public.providers;
create trigger providers_touch before update on public.providers
  for each row execute function public.sl_touch_updated_at();
drop trigger if exists services_touch on public.services;
create trigger services_touch before update on public.services
  for each row execute function public.sl_touch_updated_at();


create or replace function public.sl_handle_new_user() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.profiles (id, email, name)
  values (new.id, coalesce(new.email, ''), public.sl_name_from_email(new.email))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.sl_handle_new_user();


create or replace function public.sl_recalc_service_rating(p_service bigint) returns void
language plpgsql set search_path = public, pg_temp as $$
begin
  update public.services s
     set rating_avg   = coalesce((select round(avg(r.stars)::numeric, 2) from public.reviews r where r.service_id = p_service), 0),
         rating_count = (select count(*) from public.reviews r where r.service_id = p_service)
   where s.id = p_service;
end $$;

create or replace function public.sl_reviews_after() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if tg_op = 'DELETE' then
    perform public.sl_recalc_service_rating(old.service_id);
    return old;
  end if;
  perform public.sl_recalc_service_rating(new.service_id);
  if tg_op = 'UPDATE' and old.service_id is distinct from new.service_id then
    perform public.sl_recalc_service_rating(old.service_id);
  end if;
  return new;
end $$;

drop trigger if exists reviews_after on public.reviews;
create trigger reviews_after after insert or update of stars, service_id or delete on public.reviews
  for each row execute function public.sl_reviews_after();



create or replace function public.sl_notify(p_user uuid, p_title text, p_message text,
                                            p_icon text default 'bell', p_ref text default null)
returns void language plpgsql set search_path = public, pg_temp as $$
begin
  if p_user is null then return; end if;
  if p_ref is not null and exists (
       select 1 from public.notifications n where n.user_id = p_user and n.ref = p_ref and n.unread) then
    return;
  end if;
  insert into public.notifications (user_id, title, message, icon, ref)
  values (p_user, p_title, p_message, coalesce(p_icon, 'bell'), p_ref);
end $$;

create or replace function public.sl_display_name(p_user uuid) returns text
language sql stable as $$
  select coalesce(
    (select nullif(btrim(pr.full_name), '') from public.providers pr where pr.user_id = p_user),
    (select nullif(btrim(p.name), '')       from public.profiles  p  where p.id = p_user),
    (select split_part(p.email, '@', 1)     from public.profiles  p  where p.id = p_user),
    'User')
$$;

create or replace function public.sl_assert_admin(p_user uuid) returns void
language plpgsql set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from public.profiles where id = p_user and is_admin) then
    perform public.sl_err('forbidden', 'Admin access required.');
  end if;
end $$;

create or replace function public.sl_log(p_admin uuid, p_text text) returns void
language plpgsql set search_path = public, pg_temp as $$
begin
  insert into public.admin_log (admin_id, admin_email, message)
  values (p_admin, coalesce((select email from public.profiles where id = p_admin), ''), p_text);
end $$;






create or replace function public.sl_profile_json(p public.profiles) returns jsonb
language sql stable as $$
  select jsonb_build_object(
    'id', p.id, 'email', p.email, 'name', p.name, 'age', p.age, 'contact', p.contact,
    'location', p.location, 'bio', p.bio, 'avatar', p.avatar_url,
    'isAdmin', p.is_admin, 'createdAt', p.created_at,
    'complete', (btrim(p.name) <> '' and p.age is not null and btrim(p.contact) <> ''
                 and btrim(p.email) <> '' and btrim(p.location) <> ''))
$$;

create or replace function public.sl_provider_json(pr public.providers) returns jsonb
language sql stable as $$
  select jsonb_build_object(
    'id', pr.user_id, 'fullName', pr.full_name, 'contact', pr.contact, 'email', pr.email,
    'availability', pr.availability, 'address', pr.address, 'city', pr.city,
    'province', pr.province, 'lat', pr.lat, 'lng', pr.lng, 'about', pr.about,
    'createdAt', pr.created_at)
$$;


create or replace function public.sl_service_json(s public.services) returns jsonb
language sql stable as $$
  select jsonb_build_object(
    'id', s.id, 'name', s.name, 'category', s.category,
    'price', s.price, 'unit', s.unit,
    'rating', s.rating_avg, 'reviews', s.rating_count,
    'description', s.description, 'skills', to_jsonb(s.skills), 'status', s.status,
    'providerId', s.provider_id, 'provider', pr.full_name, 'providerAvatar', pf.avatar_url,
    'availability', pr.availability,
    'location', coalesce(nullif(concat_ws(', ', nullif(pr.city, ''), nullif(pr.province, '')), ''),
                         nullif(pf.location, '')),
    'createdAt', s.created_at)
  from public.providers pr
  join public.profiles pf on pf.id = pr.user_id
  where pr.user_id = s.provider_id
$$;



create or replace function public.sl_service_owner_json(s public.services) returns jsonb
language sql stable as $$
  select public.sl_service_json(s) || jsonb_build_object(
    'hired',  (select count(*) from public.bookings b where b.service_id = s.id and b.status in ('Ongoing', 'Completed')),
    'earned', (select coalesce(sum(b.subtotal), 0) from public.bookings b where b.service_id = s.id and b.status = 'Completed'))
$$;

create or replace function public.sl_booking_json(b public.bookings) returns jsonb
language sql stable as $$
  select jsonb_build_object(
    'id', b.id, 'ref', b.ref, 'serviceId', b.service_id, 'service', b.service_name,
    'category', b.category, 'providerId', b.provider_id, 'provider', b.provider_name,
    'customerId', b.customer_id, 'customer', b.customer_name,
    'status', b.status, 'createdAt', b.created_at, 'completedAt', b.completed_at,
    'location', b.location, 'when', b.when_label, 'scheduledAt', b.scheduled_at,
    'qty', b.qty, 'unit', b.unit, 'unitPrice', b.unit_price,
    'destination', case when b.dest_lat is not null
                        then jsonb_build_object('lat', b.dest_lat, 'lng', b.dest_lng) end,
    'payment', jsonb_build_object('method', b.pay_method, 'last4', coalesce(b.card_last4, ''),
                                  'subtotal', b.subtotal, 'fee', b.fee, 'total', b.total,
                                  'status', b.pay_status),
    'rated',    (select r.stars from public.reviews r where r.booking_id = b.id),
    'reviewed', coalesce((select r.comment is not null from public.reviews r where r.booking_id = b.id), false),
    'reported', exists (select 1 from public.reports x where x.booking_id = b.id),
    'report',   (select jsonb_build_object('reason', x.reason, 'details', x.details,
                                           'at', x.created_at, 'status', x.status)
                   from public.reports x where x.booking_id = b.id))
$$;

create or replace function public.sl_notification_json(n public.notifications) returns jsonb
language sql stable as $$
  select jsonb_build_object('id', n.id, 'title', n.title, 'message', n.message,
                            'icon', n.icon, 'unread', n.unread, 'createdAt', n.created_at)
$$;






create or replace function public.api_ensure_profile(p_user uuid, p_email text) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare p public.profiles;
begin
  insert into public.profiles (id, email, name)
  values (p_user, coalesce(p_email, ''), public.sl_name_from_email(p_email))
  on conflict (id) do nothing;
  select * into p from public.profiles where id = p_user;
  return public.sl_profile_json(p);
end $$;

create or replace function public.api_me(p_user uuid) returns jsonb
language plpgsql stable set search_path = public, pg_temp as $$
declare p public.profiles; pr public.providers;
begin
  select * into p from public.profiles where id = p_user;
  if not found then perform public.sl_err('unauthorized', 'Account not found.'); end if;
  select * into pr from public.providers where user_id = p_user;
  return jsonb_build_object(
    'profile', public.sl_profile_json(p),
    'isProvider', pr.user_id is not null,
    'provider', case when pr.user_id is not null then public.sl_provider_json(pr) end,
    'cartCount', (select count(*) from public.cart_items c
                    join public.services s on s.id = c.service_id and s.status = 'active'
                   where c.user_id = p_user),
    'unreadNotifications', (select count(*) from public.notifications n where n.user_id = p_user and n.unread));
end $$;



create or replace function public.api_update_profile(p_user uuid, p_patch jsonb) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare p public.profiles; v text; v_age int;
begin
  select * into p from public.profiles where id = p_user for update;
  if not found then perform public.sl_err('unauthorized', 'Account not found.'); end if;

  if p_patch ? 'name' then
    v := btrim(coalesce(p_patch->>'name', ''));
    if v = '' or char_length(v) > 100 then perform public.sl_err('invalid', 'Enter your name (up to 100 characters).'); end if;
    p.name := v;
  end if;
  if p_patch ? 'age' then
    begin
      v_age := (p_patch->>'age')::int;
    exception when others then
      perform public.sl_err('invalid', 'Age must be a whole number from 1 to 120.');
    end;
    if v_age is null or v_age < 1 or v_age > 120 then perform public.sl_err('invalid', 'Age must be a whole number from 1 to 120.'); end if;
    p.age := v_age;
  end if;
  if p_patch ? 'contact' then
    v := btrim(coalesce(p_patch->>'contact', ''));
    if v = '' or char_length(v) > 40 then perform public.sl_err('invalid', 'Enter a contact number.'); end if;
    p.contact := v;
  end if;
  if p_patch ? 'location' then
    v := btrim(coalesce(p_patch->>'location', ''));
    if v = '' or char_length(v) > 200 then perform public.sl_err('invalid', 'Enter your location.'); end if;
    p.location := v;
  end if;
  if p_patch ? 'bio' then
    v := btrim(coalesce(p_patch->>'bio', ''));
    if char_length(v) > 200 then perform public.sl_err('invalid', 'Bio can be at most 200 characters.'); end if;
    p.bio := v;
  end if;
  if p_patch ? 'email' then
    v := lower(btrim(coalesce(p_patch->>'email', '')));
    if v !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v) > 254 then perform public.sl_err('invalid', 'Enter a valid email address.'); end if;
    if exists (select 1 from public.profiles x where lower(x.email) = v and x.id <> p_user) then
      perform public.sl_err('conflict', 'That email is already in use.');
    end if;
    p.email := v;
  end if;

  update public.profiles
     set name = p.name, age = p.age, contact = p.contact, location = p.location,
         bio = p.bio, email = p.email
   where id = p_user;
  select * into p from public.profiles where id = p_user;
  return public.sl_profile_json(p);
end $$;

create or replace function public.api_set_avatar(p_user uuid, p_url text) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare p public.profiles;
begin
  update public.profiles set avatar_url = p_url where id = p_user;
  select * into p from public.profiles where id = p_user;
  if not found then perform public.sl_err('unauthorized', 'Account not found.'); end if;
  return public.sl_profile_json(p);
end $$;

create or replace function public.api_is_admin(p_user uuid) returns boolean
language sql stable as $$
  select coalesce((select is_admin from public.profiles where id = p_user), false)
$$;

create or replace function public.api_set_admin(p_user uuid, p_value boolean) returns void
language sql as $$
  update public.profiles set is_admin = p_value where id = p_user
$$;






create or replace function public.api_list_categories() returns jsonb
language sql stable as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', c.name, 'blurb', c.blurb,
                                               'skills', to_jsonb(c.default_skills))
                            order by c.sort_order), '[]'::jsonb)
  from public.categories c
$$;




create or replace function public.api_list_services(p_filters jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable set search_path = public, pg_temp as $$
declare
  v_cat    text    := nullif(btrim(p_filters->>'category'), '');
  v_q      text    := nullif(btrim(p_filters->>'q'), '');
  v_max    numeric := nullif(p_filters->>'maxPrice', '')::numeric;
  v_min    numeric := nullif(p_filters->>'minRating', '')::numeric;
  v_unit   text    := nullif(btrim(p_filters->>'unit'), '');
  v_prov   uuid    := nullif(p_filters->>'providerId', '')::uuid;
  v_sort   text    := coalesce(nullif(p_filters->>'sort', ''), 'relevance');
  v_limit  int     := least(greatest(coalesce(nullif(p_filters->>'limit', '')::int, 200), 1), 200);
  v_offset int     := greatest(coalesce(nullif(p_filters->>'offset', '')::int, 0), 0);
  v_like   text;
  v_total  int;
  v_items  jsonb;
begin
  if v_q is not null then
    v_like := '%' || replace(replace(replace(lower(v_q), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  with base as (
    select s.id,
           count(*) over () as total,
           row_number() over (order by
             case when v_sort = 'price_asc'  then s.price end asc,
             case when v_sort = 'price_desc' then s.price end desc,
             case when v_sort = 'newest'     then s.id end desc,
             case when v_sort in ('relevance', 'rating') then s.rating_avg end desc,
             case when v_sort in ('relevance', 'rating') then s.rating_count end desc,
             s.id asc) as rn
      from public.services s
      join public.providers pr on pr.user_id = s.provider_id
     where s.status = 'active'
       and (v_cat  is null or s.category = v_cat)
       and (v_like is null or lower(s.name || ' ' || pr.full_name || ' ' || s.category) like v_like)
       and (v_max  is null or s.price <= v_max)
       and (v_min  is null or s.rating_avg >= v_min)
       and (v_unit is null or s.unit = v_unit)
       and (v_prov is null or s.provider_id = v_prov)
  ), page as (
    select * from base where rn > v_offset and rn <= v_offset + v_limit
  )
  select coalesce(max(page.total), 0),
         coalesce(jsonb_agg(public.sl_service_json(s) order by page.rn), '[]'::jsonb)
    into v_total, v_items
    from page join public.services s on s.id = page.id;

  return jsonb_build_object('total', v_total, 'items', v_items);
end $$;

create or replace function public.api_get_service(p_id bigint, p_viewer uuid default null) returns jsonb
language plpgsql stable set search_path = public, pg_temp as $$
declare s public.services; v jsonb;
begin
  select * into s from public.services where id = p_id;
  if not found or s.status = 'deleted'
     or (s.status = 'removed' and s.provider_id is distinct from p_viewer) then
    perform public.sl_err('not_found', 'Service not found.');
  end if;

  v := public.sl_service_json(s);
  return v || jsonb_build_object(
    'isOwn',   coalesce(p_viewer = s.provider_id, false),
    'hired',   exists (select 1 from public.bookings b
                        where b.customer_id = p_viewer and b.service_id = s.id and b.status in ('Ongoing', 'Completed')),
    'myRating', (select r.stars from public.reviews r
                  where r.service_id = s.id and r.author_id = p_viewer and r.booking_id is not null
                  order by r.created_at desc limit 1),
    'canReview', exists (select 1 from public.reviews r
                          where r.service_id = s.id and r.author_id = p_viewer
                            and r.booking_id is not null and r.comment is null),
    'inCart',  exists (select 1 from public.cart_items c where c.user_id = p_viewer and c.service_id = s.id),
    'reviewList', (select coalesce(jsonb_agg(jsonb_build_object(
                    'id', r.id, 'name', r.author_name, 'stars', r.stars, 'comment', r.comment,
                    'images', to_jsonb(r.images), 'date', coalesce(r.commented_at, r.created_at),
                    'reply', case when r.reply is not null
                                  then jsonb_build_object('text', r.reply, 'at', r.reply_at, 'by', v->>'provider') end)
                    order by coalesce(r.commented_at, r.created_at) desc), '[]'::jsonb)
                  from (select * from public.reviews x
                         where x.service_id = s.id and x.comment is not null
                         order by coalesce(x.commented_at, x.created_at) desc limit 50) r));
end $$;


create or replace function public.api_get_provider(p_id uuid, p_viewer uuid default null) returns jsonb
language plpgsql stable set search_path = public, pg_temp as $$
declare pr public.providers; pf public.profiles; v_reviews int; v_rating numeric;
begin
  select * into pr from public.providers where user_id = p_id;
  if not found then perform public.sl_err('not_found', 'Provider not found.'); end if;
  select * into pf from public.profiles where id = p_id;

  select coalesce(sum(s.rating_count), 0),
         case when coalesce(sum(s.rating_count), 0) > 0
              then round(sum(s.rating_avg * s.rating_count) / sum(s.rating_count), 2) else 0 end
    into v_reviews, v_rating
    from public.services s where s.provider_id = p_id and s.status = 'active';

  return jsonb_build_object(
    'id', pr.user_id, 'name', pr.full_name, 'own', coalesce(p_viewer = p_id, false),
    'avatar', pf.avatar_url,
    'bio', coalesce(nullif(btrim(pf.bio), ''), nullif(btrim(pr.about), ''), ''),
    'location', coalesce(nullif(concat_ws(', ', nullif(pr.city, ''), nullif(pr.province, '')), ''), nullif(pf.location, '')),
    'availability', pr.availability,
    'memberSince', pr.created_at,
    'responds', null,
    'rating', v_rating, 'reviews', v_reviews,
    'services', (select coalesce(jsonb_agg(public.sl_service_json(s) order by s.rating_avg desc, s.id), '[]'::jsonb)
                   from public.services s where s.provider_id = p_id and s.status = 'active'),
    'categories', (select coalesce(jsonb_agg(distinct s.category), '[]'::jsonb)
                     from public.services s where s.provider_id = p_id and s.status = 'active'),
    'skills', (select coalesce(jsonb_agg(distinct k), '[]'::jsonb)
                 from public.services s, unnest(s.skills) k
                where s.provider_id = p_id and s.status = 'active'),
    'cheapest', (select jsonb_build_object('price', s.price, 'unit', s.unit)
                   from public.services s where s.provider_id = p_id and s.status = 'active'
                  order by s.price asc, s.id asc limit 1),
    'latestReviews', (select coalesce(jsonb_agg(jsonb_build_object(
                          'name', r.author_name, 'stars', r.stars, 'comment', r.comment,
                          'date', coalesce(r.commented_at, r.created_at), 'service', sv.name)
                          order by coalesce(r.commented_at, r.created_at) desc), '[]'::jsonb)
                        from (select x.* from public.reviews x
                                join public.services s2 on s2.id = x.service_id
                               where s2.provider_id = p_id and s2.status = 'active' and x.comment is not null
                               order by coalesce(x.commented_at, x.created_at) desc limit 4) r
                        join public.services sv on sv.id = r.service_id));
end $$;






create or replace function public.api_cart_list(p_user uuid) returns jsonb
language sql stable set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'count', count(*),
    'items', coalesce(jsonb_agg(public.sl_service_json(s) order by c.created_at), '[]'::jsonb))
  from public.cart_items c
  join public.services s on s.id = c.service_id and s.status = 'active'
  where c.user_id = p_user
$$;

create or replace function public.api_cart_add(p_user uuid, p_service bigint) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare s public.services;
begin
  select * into s from public.services where id = p_service and status = 'active';
  if not found then perform public.sl_err('not_found', 'Service not found.'); end if;
  if s.provider_id = p_user then perform public.sl_err('invalid', 'You cannot add your own service to the cart.'); end if;
  insert into public.cart_items (user_id, service_id) values (p_user, p_service)
  on conflict do nothing;
  return public.api_cart_list(p_user);
end $$;

create or replace function public.api_cart_remove(p_user uuid, p_service bigint) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
begin
  delete from public.cart_items where user_id = p_user and service_id = p_service;
  return public.api_cart_list(p_user);
end $$;









create or replace function public.api_become_provider(p_user uuid, p_data jsonb default '{}'::jsonb) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare
  me public.profiles; pr public.providers;
  v_name text; v_contact text; v_email text; v_avail text;
  v_addr text; v_city text; v_prov text; v_about text; v_lat double precision; v_lng double precision;
begin
  select * into me from public.profiles where id = p_user;
  if not found then perform public.sl_err('unauthorized', 'Account not found.'); end if;

  select * into pr from public.providers where user_id = p_user;
  if found then
    return jsonb_build_object('created', false, 'provider', public.sl_provider_json(pr));
  end if;

  v_name    := coalesce(nullif(btrim(p_data->>'fullName'), ''), nullif(btrim(me.name), ''));
  v_contact := coalesce(nullif(btrim(p_data->>'contact'),  ''), nullif(btrim(me.contact), ''));
  v_email   := lower(coalesce(nullif(btrim(p_data->>'email'), ''), nullif(btrim(me.email), '')));
  v_avail   := coalesce(nullif(btrim(p_data->>'availability'), ''), 'Weekdays');
  v_addr    := coalesce(btrim(p_data->>'address'), '');
  v_city    := coalesce(btrim(p_data->>'city'), '');
  v_prov    := coalesce(btrim(p_data->>'province'), '');
  v_about   := coalesce(btrim(p_data->>'about'), '');

  if v_name is null or v_contact is null or v_email is null then
    perform public.sl_err('invalid', 'Complete your name, contact number and email first.');
  end if;
  if v_avail not in ('Weekdays', 'Weekends', 'Every day') then
    perform public.sl_err('invalid', 'Choose your availability.');
  end if;
  if char_length(v_name) > 100 or char_length(v_contact) > 40 or char_length(v_about) > 2000
     or char_length(v_addr) > 200 or char_length(v_city) > 100 or char_length(v_prov) > 100 then
    perform public.sl_err('invalid', 'One of the fields is too long.');
  end if;
  begin
    v_lat := nullif(p_data->>'lat', '')::double precision;
    v_lng := nullif(p_data->>'lng', '')::double precision;
  exception when others then
    perform public.sl_err('invalid', 'Map coordinates are not valid.');
  end;
  if (v_lat is null) <> (v_lng is null) or v_lat not between -90 and 90 or v_lng not between -180 and 180 then
    v_lat := null; v_lng := null;
  end if;

  insert into public.providers (user_id, full_name, contact, email, availability, address, city, province, lat, lng, about)
  values (p_user, v_name, v_contact, v_email, v_avail, v_addr, v_city, v_prov, v_lat, v_lng, v_about)
  returning * into pr;


  update public.profiles
     set name     = case when btrim(name) = ''     then v_name    else name end,
         contact  = case when btrim(contact) = ''  then v_contact else contact end,
         location = case when btrim(location) = '' and (v_city <> '' or v_prov <> '')
                         then concat_ws(', ', nullif(v_addr, ''), nullif(v_city, ''), nullif(v_prov, ''))
                         else location end
   where id = p_user;

  return jsonb_build_object('created', true, 'provider', public.sl_provider_json(pr));
end $$;

create or replace function public.sl_require_provider(p_user uuid) returns public.providers
language plpgsql stable set search_path = public, pg_temp as $$
declare pr public.providers;
begin
  select * into pr from public.providers where user_id = p_user;
  if not found then perform public.sl_err('forbidden', 'Become a provider first.'); end if;
  return pr;
end $$;



create or replace function public.api_provider_dashboard(p_user uuid) returns jsonb
language plpgsql stable set search_path = public, pg_temp as $$
declare pr public.providers; v_reviews int; v_rating numeric;
begin
  pr := public.sl_require_provider(p_user);

  select coalesce(sum(s.rating_count), 0),
         case when coalesce(sum(s.rating_count), 0) > 0
              then round(sum(s.rating_avg * s.rating_count) / sum(s.rating_count), 2) else 0 end
    into v_reviews, v_rating
    from public.services s where s.provider_id = p_user and s.status in ('active', 'removed');

  return jsonb_build_object(
    'provider', public.sl_provider_json(pr),

    'salary', (select coalesce(sum(b.subtotal), 0) from public.bookings b
                where b.provider_id = p_user and b.status = 'Completed'),
    'rating', v_rating, 'reviews', v_reviews,
    'services', (select coalesce(jsonb_agg(public.sl_service_owner_json(s) order by s.id), '[]'::jsonb)
                   from public.services s where s.provider_id = p_user and s.status in ('active', 'removed')),
    'demand', public.api_demand(5));
end $$;


create or replace function public.api_provider_save_service(p_user uuid, p_id bigint, p_data jsonb) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare
  pr public.providers; s public.services;
  v_name text := btrim(coalesce(p_data->>'name', ''));
  v_cat text := btrim(coalesce(p_data->>'category', ''));
  v_unit text := btrim(coalesce(p_data->>'unit', ''));
  v_desc text := btrim(coalesce(p_data->>'description', ''));
  v_price numeric;
  v_skills text[];
  r record;
begin
  pr := public.sl_require_provider(p_user);

  if char_length(v_name) < 2 or char_length(v_name) > 120 then perform public.sl_err('invalid', 'Service name must be 2 to 120 characters.'); end if;
  if not exists (select 1 from public.categories where name = v_cat) then perform public.sl_err('invalid', 'Choose a category.'); end if;
  if v_unit not in ('per hour', 'per day', 'per job') then perform public.sl_err('invalid', 'Choose a pricing type.'); end if;
  if v_desc = '' or char_length(v_desc) > 2000 then perform public.sl_err('invalid', 'Enter a description (up to 2000 characters).'); end if;
  begin
    v_price := (p_data->>'price')::numeric;
  exception when others then
    perform public.sl_err('invalid', 'Enter a valid price.');
  end;
  if v_price is null or v_price < 0 or v_price > 10000000 then perform public.sl_err('invalid', 'Enter a valid price.'); end if;


  select coalesce(array_agg(y.k order by y.n), '{}') into v_skills
    from (select d.k, d.n
            from (select distinct on (lower(btrim(e))) left(btrim(e), 40) as k, n
                    from jsonb_array_elements_text(coalesce(p_data->'skills', '[]'::jsonb)) with ordinality as t(e, n)
                   where btrim(e) <> ''
                   order by lower(btrim(e)), n) d
           order by d.n limit 12) y;

  if p_id is null then
    insert into public.services (provider_id, name, category, price, unit, description, skills)
    values (p_user, v_name, v_cat, v_price, v_unit, v_desc, v_skills)
    returning * into s;


    for r in
      select q.id, q.user_id from public.service_requests q
       where q.notified_at is null and q.user_id is not null and q.user_id <> p_user
         and cardinality(public.sl_stems(q.name)) > 0
         and public.sl_stems(q.name) <@ public.sl_stems(s.name)
    loop
      perform public.sl_notify(r.user_id, 'A service you requested is now offered',
                               pr.full_name || ' now offers ' || s.name || '.', 'send', 'req:' || r.id);
      update public.service_requests set notified_at = now() where id = r.id;
    end loop;
  else
    select * into s from public.services where id = p_id and provider_id = p_user for update;
    if not found or s.status = 'deleted' then perform public.sl_err('not_found', 'Service not found.'); end if;
    if s.status = 'removed' then perform public.sl_err('conflict', 'This service was removed by an administrator and cannot be edited.'); end if;
    update public.services
       set name = v_name, category = v_cat, price = v_price, unit = v_unit, description = v_desc, skills = v_skills
     where id = p_id
    returning * into s;
  end if;

  return public.sl_service_owner_json(s);
end $$;

create or replace function public.api_provider_delete_service(p_user uuid, p_id bigint) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare s public.services;
begin
  perform public.sl_require_provider(p_user);
  select * into s from public.services where id = p_id and provider_id = p_user for update;
  if not found or s.status = 'deleted' then perform public.sl_err('not_found', 'Service not found.'); end if;
  if s.status = 'removed' then perform public.sl_err('conflict', 'This service was removed by an administrator.'); end if;
  update public.services set status = 'deleted' where id = p_id;
  delete from public.cart_items where service_id = p_id;
  return jsonb_build_object('deleted', true, 'id', p_id);
end $$;


create or replace function public.api_provider_service_reviews(p_user uuid, p_service bigint) returns jsonb
language plpgsql stable set search_path = public, pg_temp as $$
declare s public.services;
begin
  perform public.sl_require_provider(p_user);
  select * into s from public.services where id = p_service and provider_id = p_user and status <> 'deleted';
  if not found then perform public.sl_err('not_found', 'Service not found.'); end if;
  return public.sl_service_owner_json(s) || jsonb_build_object('reviewList',
    (select coalesce(jsonb_agg(jsonb_build_object(
        'id', r.id, 'name', r.author_name, 'stars', r.stars, 'comment', r.comment,
        'images', to_jsonb(r.images), 'date', coalesce(r.commented_at, r.created_at),
        'reply', case when r.reply is not null
                      then jsonb_build_object('text', r.reply, 'at', r.reply_at) end)
        order by coalesce(r.commented_at, r.created_at) desc), '[]'::jsonb)
       from public.reviews r where r.service_id = p_service and r.comment is not null));
end $$;

create or replace function public.api_provider_reply(p_user uuid, p_review bigint, p_text text) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare r public.reviews; s public.services; v_text text := btrim(coalesce(p_text, ''));
begin
  perform public.sl_require_provider(p_user);
  select * into r from public.reviews where id = p_review for update;
  if not found then perform public.sl_err('not_found', 'Review not found.'); end if;
  select * into s from public.services where id = r.service_id;
  if s.provider_id is distinct from p_user then perform public.sl_err('forbidden', 'You can only reply to reviews of your own services.'); end if;
  if r.comment is null then perform public.sl_err('invalid', 'There is no written review to reply to.'); end if;
  if r.reply is not null then perform public.sl_err('conflict', 'You already replied to this review.'); end if;
  if v_text = '' or char_length(v_text) > 1000 then perform public.sl_err('invalid', 'Write a reply (up to 1000 characters).'); end if;

  update public.reviews set reply = v_text, reply_at = now() where id = p_review;
  perform public.sl_notify(r.author_id, 'Provider replied',
                           public.sl_display_name(p_user) || ' replied to your review of ' || s.name || '.', 'message-circle');
  return jsonb_build_object('id', p_review, 'reply', jsonb_build_object('text', v_text, 'at', now()));
end $$;






create or replace function public.api_create_request(p_user uuid, p_data jsonb) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare
  v_name text := btrim(coalesce(p_data->>'name', ''));
  v_cat text := btrim(coalesce(p_data->>'category', ''));
  v_loc text := btrim(coalesce(p_data->>'location', ''));
  v_desc text := btrim(coalesce(p_data->>'description', ''));
  v_budget int := 0;
  q public.service_requests;
begin
  if char_length(v_name) < 2 or char_length(v_name) > 120 then perform public.sl_err('invalid', 'Enter the service you need.'); end if;
  if not exists (select 1 from public.categories where name = v_cat) then perform public.sl_err('invalid', 'Choose a category.'); end if;
  if v_loc = '' or char_length(v_loc) > 200 then perform public.sl_err('invalid', 'Enter a location.'); end if;
  if v_desc = '' or char_length(v_desc) > 2000 then perform public.sl_err('invalid', 'Enter the details of your request.'); end if;
  begin
    v_budget := coalesce(nullif(p_data->>'budget', '')::numeric, 0)::int;
  exception when others then
    perform public.sl_err('invalid', 'Budget must be a number.');
  end;
  if v_budget < 0 or v_budget > 10000000 then perform public.sl_err('invalid', 'Budget must be a number.'); end if;

  insert into public.service_requests (user_id, name, category, budget, location, description)
  values (p_user, v_name, v_cat, v_budget, v_loc, v_desc)
  returning * into q;

  perform public.sl_notify(p_user, 'Service request sent',
                           'We will notify you when a provider offers ' || v_name || '.', 'send');
  return jsonb_build_object('id', q.id, 'name', q.name, 'category', q.category, 'budget', q.budget,
                            'location', q.location, 'createdAt', q.created_at);
end $$;















create or replace function public.api_list_bookings(p_user uuid) returns jsonb
language sql stable set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(public.sl_booking_json(b) order by b.created_at desc), '[]'::jsonb)
  from public.bookings b where b.customer_id = p_user
$$;

create or replace function public.api_get_booking(p_user uuid, p_id uuid) returns jsonb
language plpgsql stable set search_path = public, pg_temp as $$
declare b public.bookings;
begin
  select * into b from public.bookings where id = p_id;
  if not found or (b.customer_id is distinct from p_user and b.provider_id is distinct from p_user) then
    perform public.sl_err('not_found', 'Booking not found.');
  end if;
  return public.sl_booking_json(b);
end $$;


create or replace function public.api_finish_booking(p_user uuid, p_id uuid) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare b public.bookings;
begin
  select * into b from public.bookings where id = p_id and customer_id = p_user for update;
  if not found then perform public.sl_err('not_found', 'Booking not found.'); end if;
  if b.status <> 'Ongoing' then perform public.sl_err('conflict', 'Only an ongoing booking can be marked as finished.'); end if;

  update public.bookings
     set status = 'Completed', completed_at = now(),
         pay_status = case pay_status when 'held' then 'released' when 'due-cash' then 'paid-cash' else pay_status end
   where id = p_id
  returning * into b;

  perform public.sl_notify(p_user,
    case b.pay_status when 'released' then 'Payment released' else 'Cash payment recorded' end,
    '₱' || to_char(b.total, 'FM999,999,999,990') || ' for ' || b.service_name || '.', 'wallet');
  perform public.sl_notify(p_user, 'Review reminder',
    'Share your experience by leaving a rating for your completed service.', 'star');
  perform public.sl_notify(b.provider_id, 'Job completed',
    b.customer_name || ' marked ' || b.service_name || ' as finished. ₱'
      || to_char(b.subtotal, 'FM999,999,999,990') || ' added to your earnings.', 'wallet');
  return public.sl_booking_json(b);
end $$;


create or replace function public.api_rate_booking(p_user uuid, p_id uuid, p_stars int) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare b public.bookings; me public.profiles;
begin
  select * into b from public.bookings where id = p_id and customer_id = p_user for update;
  if not found then perform public.sl_err('not_found', 'Booking not found.'); end if;
  if b.status <> 'Completed' then perform public.sl_err('conflict', 'You can rate a job once it is completed.'); end if;
  if b.service_id is null then perform public.sl_err('conflict', 'This service no longer exists.'); end if;
  if p_stars is null or p_stars < 1 or p_stars > 5 then perform public.sl_err('invalid', 'Choose a rating from 1 to 5.'); end if;
  if exists (select 1 from public.reviews where booking_id = p_id) then
    perform public.sl_err('conflict', 'You already rated this job.');
  end if;

  select * into me from public.profiles where id = p_user;
  insert into public.reviews (service_id, booking_id, author_id, author_name, stars)
  values (b.service_id, p_id, p_user, coalesce(nullif(btrim(me.name), ''), split_part(me.email, '@', 1)), p_stars);

  perform public.sl_notify(b.provider_id, 'New rating',
    b.customer_name || ' rated ' || b.service_name || ' ' || p_stars || ' out of 5.', 'star');
  return public.sl_booking_json(b);
end $$;



create or replace function public.api_review_booking(p_user uuid, p_booking uuid, p_service bigint,
                                                    p_text text, p_images jsonb default '[]'::jsonb) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare r public.reviews; b public.bookings; v_text text := btrim(coalesce(p_text, '')); v_images text[];
begin
  if p_booking is not null then
    select * into r from public.reviews where booking_id = p_booking and author_id = p_user for update;
  else
    select * into r from public.reviews
     where service_id = p_service and author_id = p_user and booking_id is not null and comment is null
     order by created_at desc limit 1 for update;
  end if;
  if not found then perform public.sl_err('conflict', 'Rate this service from your History first.'); end if;
  if r.comment is not null then perform public.sl_err('conflict', 'You already reviewed this job.'); end if;
  if v_text = '' or char_length(v_text) > 2000 then perform public.sl_err('invalid', 'Write your review (up to 2000 characters).'); end if;

  select coalesce(array_agg(e), '{}') into v_images from jsonb_array_elements_text(coalesce(p_images, '[]'::jsonb)) e;
  if cardinality(v_images) > 4 then perform public.sl_err('invalid', 'You can attach up to 4 images.'); end if;

  update public.reviews set comment = v_text, images = v_images, commented_at = now() where id = r.id;
  select * into b from public.bookings where id = r.booking_id;
  perform public.sl_notify(b.provider_id, 'New review',
    r.author_name || ' reviewed ' || b.service_name || '.', 'message-circle');
  return jsonb_build_object('id', r.id, 'stars', r.stars, 'comment', v_text, 'images', to_jsonb(v_images),
                            'serviceId', r.service_id, 'bookingId', r.booking_id);
end $$;


create or replace function public.api_report_booking(p_user uuid, p_id uuid, p_reason text,
                                                    p_details text, p_evidence jsonb) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare b public.bookings; x public.reports; v_details text := btrim(coalesce(p_details, '')); v_ev text[];
begin
  select * into b from public.bookings where id = p_id and customer_id = p_user for update;
  if not found then perform public.sl_err('not_found', 'Booking not found.'); end if;
  if b.status <> 'Completed' then perform public.sl_err('conflict', 'You can report a job once it is completed.'); end if;
  if exists (select 1 from public.reports where booking_id = p_id) then
    perform public.sl_err('conflict', 'You already reported this job.');
  end if;
  if coalesce(p_reason, '') not in ('Did not show up','Unsafe behavior','Asked for extra or off-app payment',
       'Poor quality of work','Rude or disrespectful','Damaged or took property','Fake or misleading profile','Other') then
    perform public.sl_err('invalid', 'Choose what went wrong.');
  end if;
  if char_length(v_details) < 20 then perform public.sl_err('invalid', 'Describe what happened in at least 20 characters.'); end if;
  if char_length(v_details) > 500 then perform public.sl_err('invalid', 'The description can be at most 500 characters.'); end if;
  select coalesce(array_agg(e), '{}') into v_ev from jsonb_array_elements_text(coalesce(p_evidence, '[]'::jsonb)) e;
  if cardinality(v_ev) < 1 then perform public.sl_err('invalid', 'Add at least one photo or screenshot as evidence.'); end if;
  if cardinality(v_ev) > 4 then perform public.sl_err('invalid', 'You can add up to 4 images.'); end if;

  insert into public.reports (booking_id, reporter_id, reporter_name, provider_id, provider_name, service_name, reason, details, evidence)
  values (p_id, p_user, b.customer_name, b.provider_id, b.provider_name, b.service_name, p_reason, v_details, v_ev)
  returning * into x;

  perform public.sl_notify(p_user, 'Report received',
    'We will review your report about ' || b.provider_name || ' and update you here.', 'flag');
  return public.sl_booking_json(b);
end $$;







create or replace function public.api_post_location(p_user uuid, p_booking uuid, p_lat double precision,
                                                    p_lng double precision, p_speed real default 0) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare b public.bookings; v_d double precision;
begin
  select * into b from public.bookings where id = p_booking and provider_id = p_user for update;
  if not found then perform public.sl_err('not_found', 'Booking not found.'); end if;
  if b.status <> 'Ongoing' then perform public.sl_err('conflict', 'This job is not ongoing.'); end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    perform public.sl_err('invalid', 'Location is not valid.');
  end if;

  insert into public.booking_locations (booking_id, lat, lng, speed)
  values (p_booking, p_lat, p_lng, least(greatest(coalesce(p_speed, 0), 0), 250));


  delete from public.booking_locations
   where booking_id = p_booking
     and id not in (select id from public.booking_locations where booking_id = p_booking order by id desc limit 300);

  if b.on_the_way_at is null then
    update public.bookings set on_the_way_at = now() where id = p_booking;
    perform public.sl_notify(b.customer_id, 'Provider on the way', b.provider_name || ' is heading to your location.', 'navigation');
  end if;
  if b.dest_lat is not null and b.arrived_at is null then
    v_d := public.sl_meters(p_lat, p_lng, b.dest_lat, b.dest_lng);
    if v_d < 40 then
      update public.bookings set arrived_at = now() where id = p_booking;
      perform public.sl_notify(b.customer_id, 'Provider arrived', b.provider_name || ' has arrived for ' || b.service_name || '.', 'map-pin');
    end if;
  end if;
  return jsonb_build_object('ok', true);
end $$;


create or replace function public.api_track(p_user uuid, p_booking uuid) returns jsonb
language plpgsql stable set search_path = public, pg_temp as $$
declare b public.bookings; l record; v_d double precision; v_done boolean; v_step int; v_age int;
begin
  select * into b from public.bookings
   where id = p_booking and (customer_id = p_user or provider_id = p_user);
  if not found then perform public.sl_err('not_found', 'Booking not found.'); end if;

  select lat, lng, speed, created_at into l from public.booking_locations
   where booking_id = p_booking order by id desc limit 1;

  v_done := b.status = 'Completed';
  if l.lat is not null and b.dest_lat is not null then
    v_d := public.sl_meters(l.lat, l.lng, b.dest_lat, b.dest_lng);
  end if;
  v_step := case when v_done or (v_d is not null and v_d < 40) then 2
                 when l.lat is null then 0 else 1 end;
  v_age := case when l.lat is null then null else floor(extract(epoch from (now() - l.created_at)))::int end;

  return jsonb_build_object(
    'id', b.id, 'ref', b.ref, 'service', b.service_name, 'provider', b.provider_name,
    'status', b.status, 'when', b.when_label, 'location', b.location,
    'destination', case when b.dest_lat is not null then jsonb_build_object('lat', b.dest_lat, 'lng', b.dest_lng) end,
    'step', v_step, 'done', v_done,
    'last', case when l.lat is not null then jsonb_build_object('lat', l.lat, 'lng', l.lng, 'ts', l.created_at, 'speed', l.speed) end,
    'crumbs', (select coalesce(jsonb_agg(jsonb_build_object('lat', c.lat, 'lng', c.lng) order by c.id), '[]'::jsonb)
                 from (select * from public.booking_locations where booking_id = p_booking order by id desc limit 300) c),
    'distanceM', case when v_d is null then null else round(v_d)::int end,
    'etaMin', case when v_d is null or v_step = 2 then null else greatest(1, round(v_d * 1.3 / 417))::int end,
    'speedKmh', case when v_step = 1 then round(coalesce(l.speed, 0))::int else 0 end,
    'ageSeconds', v_age,
    'stale', (not v_done) and v_age is not null and v_age > 15,
    'payment', jsonb_build_object('method', b.pay_method, 'last4', coalesce(b.card_last4, ''),
                                  'subtotal', b.subtotal, 'fee', b.fee, 'total', b.total, 'status', b.pay_status));
end $$;


create or replace function public.api_active_booking(p_user uuid) returns jsonb
language sql stable set search_path = public, pg_temp as $$
  select public.sl_booking_json(b) from public.bookings b
   where b.customer_id = p_user and b.status = 'Ongoing'
   order by b.created_at desc limit 1
$$;

create or replace function public.api_notifications(p_user uuid) returns jsonb
language sql stable set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'unread', (select count(*) from public.notifications where user_id = p_user and unread),
    'items', coalesce((select jsonb_agg(public.sl_notification_json(n) order by n.created_at desc, n.id desc)
                         from (select * from public.notifications where user_id = p_user
                                order by created_at desc, id desc limit 100) n), '[]'::jsonb))
$$;

create or replace function public.api_notification_update(p_user uuid, p_id bigint, p_unread boolean) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare n public.notifications;
begin
  update public.notifications set unread = coalesce(p_unread, false)
   where id = p_id and user_id = p_user returning * into n;
  if not found then perform public.sl_err('not_found', 'Notification not found.'); end if;
  return public.sl_notification_json(n);
end $$;

create or replace function public.api_notification_delete(p_user uuid, p_id bigint) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
begin
  delete from public.notifications where id = p_id and user_id = p_user;
  if not found then perform public.sl_err('not_found', 'Notification not found.'); end if;
  return jsonb_build_object('deleted', true, 'id', p_id);
end $$;

create or replace function public.api_notifications_read_all(p_user uuid) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
begin
  update public.notifications set unread = false where user_id = p_user and unread;
  return jsonb_build_object('ok', true);
end $$;






create or replace function public.sl_conversation(p_a uuid, p_b uuid, p_create boolean) returns uuid
language plpgsql set search_path = public, pg_temp as $$
declare v_lo uuid := least(p_a, p_b); v_hi uuid := greatest(p_a, p_b); v_id uuid;
begin
  select id into v_id from public.conversations where user_a = v_lo and user_b = v_hi;
  if v_id is null and p_create then
    insert into public.conversations (user_a, user_b) values (v_lo, v_hi)
    on conflict (user_a, user_b) do nothing;
    select id into v_id from public.conversations where user_a = v_lo and user_b = v_hi;
  end if;
  return v_id;
end $$;

create or replace function public.api_chat_list(p_user uuid) returns jsonb
language sql stable set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'userId', o.other_id,
           'name', public.sl_display_name(o.other_id),
           'avatar', (select avatar_url from public.profiles where id = o.other_id),
           'isProvider', exists (select 1 from public.providers where user_id = o.other_id),
           'lastText', lm.body, 'lastMine', lm.sender_id = p_user, 'lastAt', lm.created_at,
           'unread', (select count(*) from public.messages m
                       where m.conversation_id = o.id and m.sender_id <> p_user and m.read_at is null))
           order by lm.created_at desc), '[]'::jsonb)
  from (select c.id, case when c.user_a = p_user then c.user_b else c.user_a end as other_id
          from public.conversations c where p_user in (c.user_a, c.user_b)) o
  join lateral (select m.body, m.sender_id, m.created_at from public.messages m
                 where m.conversation_id = o.id order by m.id desc limit 1) lm on true
$$;


create or replace function public.api_chat_messages(p_user uuid, p_other uuid, p_after bigint default 0) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare v_conv uuid;
begin
  if not exists (select 1 from public.profiles where id = p_other) then
    perform public.sl_err('not_found', 'That person does not exist.');
  end if;
  v_conv := public.sl_conversation(p_user, p_other, false);
  if v_conv is not null then
    update public.messages set read_at = now()
     where conversation_id = v_conv and sender_id <> p_user and read_at is null;
  end if;
  return jsonb_build_object(
    'with', jsonb_build_object('userId', p_other, 'name', public.sl_display_name(p_other),
                               'avatar', (select avatar_url from public.profiles where id = p_other),
                               'isProvider', exists (select 1 from public.providers where user_id = p_other)),
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'mine', m.sender_id = p_user,
                                                              'text', m.body, 'createdAt', m.created_at) order by m.id)
                            from (select * from public.messages
                                   where conversation_id = v_conv and id > coalesce(p_after, 0)
                                   order by id desc limit 200) m), '[]'::jsonb));
end $$;

create or replace function public.api_chat_send(p_user uuid, p_other uuid, p_text text) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare v_conv uuid; v_text text := btrim(coalesce(p_text, '')); m public.messages;
begin
  if p_other = p_user then perform public.sl_err('invalid', 'You cannot message yourself.'); end if;
  if not exists (select 1 from public.profiles where id = p_other) then
    perform public.sl_err('not_found', 'That person does not exist.');
  end if;
  if v_text = '' or char_length(v_text) > 2000 then perform public.sl_err('invalid', 'Write a message (up to 2000 characters).'); end if;

  v_conv := public.sl_conversation(p_user, p_other, true);
  insert into public.messages (conversation_id, sender_id, body) values (v_conv, p_user, v_text) returning * into m;
  update public.conversations set last_message_at = now() where id = v_conv;
  perform public.sl_notify(p_other, 'New message',
    public.sl_display_name(p_user) || ' sent you a message.', 'message-circle', 'chat:' || p_user);
  return jsonb_build_object('id', m.id, 'mine', true, 'text', m.body, 'createdAt', m.created_at);
end $$;









create or replace function public.sl_provider_stats()
returns table (provider_id uuid, name text, services int, reviews int, rating numeric, low int,
               flagged int, open_reports int, warnings int, status_kind text, status_label text)
language sql stable set search_path = public, pg_temp as $$
  with sv as (
    select s.provider_id, s.id, s.rating_avg, s.rating_count,
           (select count(*) from public.reviews r
             where r.service_id = s.id and r.stars <= public.sl_setting('low_rating_max', 2)) as low
      from public.services s where s.status = 'active'
  ), agg as (
    select pr.user_id as uid, pr.full_name as fname,
           count(sv.id)::int as services,
           coalesce(sum(sv.rating_count), 0)::int as reviews,
           case when coalesce(sum(sv.rating_count), 0) > 0
                then round(sum(sv.rating_avg * sv.rating_count) / sum(sv.rating_count), 2) else 0 end as rating,
           coalesce(sum(sv.low), 0)::int as low,
           (count(*) filter (where sv.low >= public.sl_setting('low_rating_remove_at', 5)))::int as flagged
      from public.providers pr left join sv on sv.provider_id = pr.user_id
     group by pr.user_id, pr.full_name
  ), rp as (
    select r.provider_id as pid, count(*)::int as n from public.reports r where r.status = 'open' group by 1
  ), wn as (
    select w.provider_id as pid, count(*)::int as n from public.provider_warnings w group by 1
  )
  select a.uid, a.fname, a.services, a.reviews, a.rating, a.low, a.flagged,
         coalesce(rp.n, 0), coalesce(wn.n, 0),
         case when coalesce(wn.n, 0) >= 3 then 'bad'
              when coalesce(wn.n, 0) > 0 then 'warn'
              when coalesce(rp.n, 0) >= 2 or a.flagged > 0 or (a.reviews > 0 and a.rating < 4.5) then 'warn'
              else 'ok' end,
         case when coalesce(wn.n, 0) >= 3 then 'Review for suspension'
              when coalesce(wn.n, 0) > 0 then 'Warned (' || wn.n || ')'
              when coalesce(rp.n, 0) >= 2 or a.flagged > 0 or (a.reviews > 0 and a.rating < 4.5) then 'Needs attention'
              else 'Good standing' end
    from agg a left join rp on rp.pid = a.uid left join wn on wn.pid = a.uid
$$;

create or replace function public.api_admin_overview(p_admin uuid) returns jsonb
language plpgsql stable set search_path = public, pg_temp as $$
declare v_max numeric := public.sl_setting('low_rating_max', 2); v_at numeric := public.sl_setting('low_rating_remove_at', 5);
begin
  perform public.sl_assert_admin(p_admin);
  return jsonb_build_object(
    'thresholds', jsonb_build_object('lowMax', v_max, 'removeAt', v_at),
    'kpis', jsonb_build_object(
      'providers', (select count(*) from public.providers),
      'services',  (select count(*) from public.services where status = 'active'),
      'avgRating', (select coalesce(round(sum(rating_avg * rating_count) / nullif(sum(rating_count), 0), 2), 0)
                      from public.services where status = 'active'),
      'reviews',   (select coalesce(sum(rating_count), 0) from public.services where status = 'active'),
      'lowRatings',(select count(*) from public.reviews r join public.services s on s.id = r.service_id
                     where s.status = 'active' and r.stars <= v_max),
      'openReports', (select count(*) from public.reports where status = 'open'),
      'warnings',  (select count(*) from public.provider_warnings)),
    'lowServices', (select coalesce(jsonb_agg(jsonb_build_object(
                      'id', t.id, 'name', t.name, 'provider', t.provider, 'providerId', t.provider_id,
                      'category', t.category, 'lowCount', t.low, 'removable', t.low >= v_at)
                      order by t.low desc, t.name), '[]'::jsonb)
                    from (select s.id, s.name, pr.full_name as provider, s.provider_id, s.category,
                                 (select count(*) from public.reviews r where r.service_id = s.id and r.stars <= v_max) as low
                            from public.services s join public.providers pr on pr.user_id = s.provider_id
                           where s.status = 'active') t
                   where t.low > 0),
    'removed', (select coalesce(jsonb_agg(jsonb_build_object(
                  'id', s.id, 'name', s.name, 'provider', pr.full_name, 'providerId', s.provider_id,
                  'category', s.category, 'removedAt', s.removed_at, 'lowCount', s.removed_low_count)
                  order by s.removed_at desc), '[]'::jsonb)
                from public.services s join public.providers pr on pr.user_id = s.provider_id
               where s.status = 'removed'),
    'openReports', (select coalesce(jsonb_agg(jsonb_build_object(
                      'id', 'R-' || r.id, 'rawId', r.id, 'provider', r.provider_name, 'providerId', r.provider_id,
                      'reason', r.reason, 'by', r.reporter_name, 'at', r.created_at)
                      order by r.created_at desc), '[]'::jsonb)
                    from public.reports r where r.status = 'open'),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('name', t.category, 'services', t.n, 'rating', t.rating)
                     order by t.category), '[]'::jsonb)
                   from (select s.category, count(*) as n,
                                case when coalesce(sum(s.rating_count), 0) > 0
                                     then round(sum(s.rating_avg * s.rating_count) / sum(s.rating_count), 2) else 0 end as rating
                           from public.services s where s.status = 'active' group by s.category) t),
    'log', (select coalesce(jsonb_agg(jsonb_build_object('at', l.created_at, 'text', l.message, 'by', l.admin_email)
                     order by l.created_at desc, l.id desc), '[]'::jsonb)
              from (select * from public.admin_log order by created_at desc, id desc limit 30) l));
end $$;


create or replace function public.api_admin_providers(p_admin uuid, p_filters jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable set search_path = public, pg_temp as $$
declare
  v_q text := lower(coalesce(btrim(p_filters->>'q'), ''));
  v_f text := coalesce(p_filters->>'status', '');
  v_s text := coalesce(nullif(p_filters->>'sort', ''), 'name');
  v_like text;
begin
  perform public.sl_assert_admin(p_admin);
  v_like := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', t.provider_id, 'name', t.name, 'services', t.services, 'rating', t.rating,
             'reviews', t.reviews, 'low', t.low, 'flagged', t.flagged, 'openReports', t.open_reports,
             'warnings', t.warnings, 'status', jsonb_build_object('kind', t.status_kind, 'label', t.status_label))
           order by
             case when v_s = 'low'     then t.rating end asc,
             case when v_s = 'lows'    then t.low end desc,
             case when v_s = 'reports' then t.open_reports end desc,
             t.name asc)
      from public.sl_provider_stats() t
     where (v_q = '' or lower(t.name) like v_like)
       and (v_f = '' or (v_f = 'ok' and t.status_kind = 'ok')
                     or (v_f = 'warned' and t.warnings > 0)
                     or (v_f = 'attn' and t.status_label = 'Needs attention'))
  ), '[]'::jsonb);
end $$;


create or replace function public.api_admin_provider_detail(p_admin uuid, p_provider uuid) returns jsonb
language plpgsql stable set search_path = public, pg_temp as $$
declare t record; v_max numeric := public.sl_setting('low_rating_max', 2); v_at numeric := public.sl_setting('low_rating_remove_at', 5);
begin
  perform public.sl_assert_admin(p_admin);
  select * into t from public.sl_provider_stats() x where x.provider_id = p_provider;
  if not found then perform public.sl_err('not_found', 'Provider not found.'); end if;

  return jsonb_build_object(
    'id', t.provider_id, 'name', t.name, 'rating', t.rating, 'reviews', t.reviews, 'low', t.low,
    'openReports', t.open_reports, 'warningCount', t.warnings,
    'status', jsonb_build_object('kind', t.status_kind, 'label', t.status_label),
    'thresholds', jsonb_build_object('lowMax', v_max, 'removeAt', v_at),
    'services', (select coalesce(jsonb_agg(jsonb_build_object(
                   'id', s.id, 'name', s.name, 'category', s.category, 'rating', s.rating_avg,
                   'reviews', s.rating_count, 'status', s.status, 'lowCount', lc.n, 'removable', s.status = 'active' and lc.n >= v_at)
                   order by s.id), '[]'::jsonb)
                 from public.services s
                 cross join lateral (select count(*) as n from public.reviews r where r.service_id = s.id and r.stars <= v_max) lc
                where s.provider_id = p_provider and s.status in ('active', 'removed')),
    'removed', (select coalesce(jsonb_agg(jsonb_build_object(
                  'id', s.id, 'name', s.name, 'category', s.category, 'removedAt', s.removed_at, 'lowCount', s.removed_low_count)
                  order by s.removed_at desc), '[]'::jsonb)
                from public.services s where s.provider_id = p_provider and s.status = 'removed'),
    'reports', (select coalesce(jsonb_agg(jsonb_build_object(
                  'id', 'R-' || r.id, 'rawId', r.id, 'reason', r.reason, 'details', r.details, 'by', r.reporter_name,
                  'at', r.created_at, 'status', r.status, 'service', r.service_name, 'evidence', to_jsonb(r.evidence))
                  order by r.created_at desc), '[]'::jsonb)
                from public.reports r where r.provider_id = p_provider),
    'reviewsList', (select coalesce(jsonb_agg(jsonb_build_object(
                      'name', x.author_name, 'stars', x.stars, 'text', x.comment, 'service', x.sname,
                      'date', coalesce(x.commented_at, x.created_at))
                      order by coalesce(x.commented_at, x.created_at) desc), '[]'::jsonb)
                    from (select r.*, s.name as sname from public.reviews r
                            join public.services s on s.id = r.service_id
                           where s.provider_id = p_provider and r.comment is not null
                           order by coalesce(r.commented_at, r.created_at) desc limit 50) x),
    'warnings', (select coalesce(jsonb_agg(jsonb_build_object(
                   'reason', w.reason, 'message', w.message, 'at', w.created_at, 'by', w.admin_email)
                   order by w.created_at desc), '[]'::jsonb)
                 from public.provider_warnings w where w.provider_id = p_provider));
end $$;

create or replace function public.api_admin_warn(p_admin uuid, p_provider uuid, p_reason text, p_message text) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare pr public.providers; v_msg text := btrim(coalesce(p_message, '')); v_email text;
begin
  perform public.sl_assert_admin(p_admin);
  select * into pr from public.providers where user_id = p_provider;
  if not found then perform public.sl_err('not_found', 'Provider not found.'); end if;
  if coalesce(p_reason, '') not in ('Repeated client complaints','No-show or late arrivals','Off-app payment requests',
       'Unsafe or rude behavior','Misleading profile or listing','Other') then
    perform public.sl_err('invalid', 'Choose a reason.');
  end if;
  if char_length(v_msg) > 300 then perform public.sl_err('invalid', 'The message can be at most 300 characters.'); end if;

  select email into v_email from public.profiles where id = p_admin;
  insert into public.provider_warnings (provider_id, reason, message, admin_id, admin_email)
  values (p_provider, p_reason, v_msg, p_admin, coalesce(v_email, ''));

  perform public.sl_log(p_admin, 'Warning sent to ' || pr.full_name || ': ' || p_reason);
  perform public.sl_notify(p_provider, 'Warning from SkillLink',
    p_reason || case when v_msg <> '' then ': ' || v_msg else '' end || ' Please review our provider guidelines.', 'flag');
  return jsonb_build_object('ok', true, 'warnings', (select count(*) from public.provider_warnings where provider_id = p_provider));
end $$;


create or replace function public.api_admin_remove_service(p_admin uuid, p_service bigint) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare s public.services; pr public.providers; v_n int; v_at numeric := public.sl_setting('low_rating_remove_at', 5);
begin
  perform public.sl_assert_admin(p_admin);
  select * into s from public.services where id = p_service for update;
  if not found or s.status = 'deleted' then perform public.sl_err('not_found', 'Service not found.'); end if;
  if s.status <> 'active' then perform public.sl_err('conflict', 'This service is not listed.'); end if;
  select count(*) into v_n from public.reviews r
   where r.service_id = p_service and r.stars <= public.sl_setting('low_rating_max', 2);
  if v_n < v_at then
    perform public.sl_err('conflict', 'A service can be removed once it has ' || v_at::int || ' valid low ratings. This one has ' || v_n || '.');
  end if;

  update public.services
     set status = 'removed', removed_at = now(), removed_by = p_admin, removed_low_count = v_n
   where id = p_service;
  delete from public.cart_items where service_id = p_service;
  select * into pr from public.providers where user_id = s.provider_id;
  perform public.sl_log(p_admin, 'Service removed: ' || s.name || ' (' || pr.full_name || '), ' || v_n || ' valid low ratings');
  perform public.sl_notify(s.provider_id, 'Service removed',
    s.name || ' was removed from the directory after ' || v_n || ' customers gave it a low rating.', 'flag');
  return jsonb_build_object('ok', true, 'id', p_service, 'lowCount', v_n);
end $$;

create or replace function public.api_admin_restore_service(p_admin uuid, p_service bigint) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare s public.services; pr public.providers;
begin
  perform public.sl_assert_admin(p_admin);
  select * into s from public.services where id = p_service for update;
  if not found or s.status <> 'removed' then perform public.sl_err('not_found', 'Removed service not found.'); end if;
  update public.services
     set status = 'active', removed_at = null, removed_by = null, removed_low_count = null
   where id = p_service;
  select * into pr from public.providers where user_id = s.provider_id;
  perform public.sl_log(p_admin, 'Service restored: ' || s.name || ' (' || pr.full_name || ')');
  perform public.sl_notify(s.provider_id, 'Service restored', s.name || ' is listed in the directory again.', 'check-circle-2');
  return jsonb_build_object('ok', true, 'id', p_service);
end $$;

create or replace function public.api_admin_resolve_report(p_admin uuid, p_report bigint) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare r public.reports;
begin
  perform public.sl_assert_admin(p_admin);
  select * into r from public.reports where id = p_report for update;
  if not found then perform public.sl_err('not_found', 'Report not found.'); end if;
  if r.status = 'resolved' then perform public.sl_err('conflict', 'This report is already resolved.'); end if;
  update public.reports set status = 'resolved', resolved_at = now(), resolved_by = p_admin where id = p_report;
  perform public.sl_log(p_admin, 'Report R-' || p_report || ' marked resolved');
  perform public.sl_notify(r.reporter_id, 'Report update',
    'We reviewed your report about ' || r.provider_name || ' and marked it as resolved.', 'flag');
  return jsonb_build_object('ok', true, 'id', 'R-' || p_report);
end $$;

create or replace function public.api_admin_log_event(p_admin uuid, p_text text) returns void
language plpgsql set search_path = public, pg_temp as $$
begin
  perform public.sl_assert_admin(p_admin);
  perform public.sl_log(p_admin, left(p_text, 300));
end $$;








create or replace function public.api_market_snapshot(p_user uuid) returns jsonb
language plpgsql stable set search_path = public, pg_temp as $$
declare pr public.providers; pf public.profiles;
begin
  select * into pf from public.profiles where id = p_user;
  select * into pr from public.providers where user_id = p_user;
  return jsonb_build_object(
    'location', coalesce(nullif(concat_ws(', ', nullif(pr.city, ''), nullif(pr.province, '')), ''), nullif(pf.location, '')),
    'own', (select coalesce(jsonb_agg(jsonb_build_object('name', s.name, 'category', s.category, 'unit', s.unit)), '[]'::jsonb)
              from public.services s where s.provider_id = p_user and s.status in ('active', 'removed')),
    'demand', (select coalesce(jsonb_agg(jsonb_build_object(
                        'name', t.nm, 'category', t.cat, 'count30', t.c30, 'countAll', t.cnt, 'avgBudget', coalesce(round(t.ab), 0))
                        order by t.c30 desc, t.cnt desc, t.first_id), '[]'::jsonb)
                 from (select count(distinct coalesce(r.user_id::text, 'r' || r.id::text)) as cnt, count(distinct coalesce(r.user_id::text, 'r' || r.id::text)) filter (where r.created_at > now() - interval '30 days') as c30,
                              min(r.id) as first_id, (array_agg(btrim(r.name) order by r.id))[1] as nm,
                              (array_agg(r.category order by r.id))[1] as cat, avg(nullif(r.budget, 0)) as ab
                         from public.service_requests r
                        where public.sl_norm(r.name) <> '' and r.created_at > now() - interval '90 days'
                        group by public.sl_norm(r.name)
                        order by count(distinct coalesce(r.user_id::text, 'r' || r.id::text)) desc, min(r.id) limit 40) t),
    'ranges', (select coalesce(jsonb_agg(jsonb_build_object(
                         'category', g.category, 'unit', g.unit, 'min', g.mn, 'max', g.mx, 'n', g.n)), '[]'::jsonb)
                 from (select s.category, s.unit, min(s.price) as mn, max(s.price) as mx, count(*) as n
                         from public.services s
                        where s.status = 'active' and s.provider_id <> p_user
                        group by s.category, s.unit) g));
end $$;






create or replace function public.api_config() returns jsonb
language sql stable as $$
  select jsonb_build_object(
    'platformFee', public.sl_setting('platform_fee', 0.05),
    'lowRatingMax', public.sl_setting('low_rating_max', 2),
    'lowRatingRemoveAt', public.sl_setting('low_rating_remove_at', 5))
$$;

create or replace function public.api_is_provider(p_user uuid) returns boolean
language sql stable as $$
  select exists (select 1 from public.providers where user_id = p_user)
$$;


create or replace function public.api_find_user_id(p_email text) returns uuid
language sql stable as $$
  select id from public.profiles where lower(email) = lower(btrim(p_email)) limit 1
$$;

-- SkillLink migration: review prompts + edit/delete reviews + photos in chat.
-- Run once in the Supabase SQL editor. Safe to run again.
-- It only adds columns/functions and replaces the three chat functions that are in db.sql.

------------------------------------------------------------------ columns
alter table public.reviews  add column if not exists edited_at timestamptz;
alter table public.messages add column if not exists images text[] not null default '{}';

-- A photo-only message has an empty body, so "body is 1..2000 characters" becomes "body OR photos".
alter table public.messages drop constraint if exists messages_body_check;
alter table public.messages drop constraint if exists messages_body_or_images;
alter table public.messages add constraint messages_body_or_images check (
  char_length(btrim(body)) <= 2000
  and cardinality(images) <= 4
  and (char_length(btrim(body)) >= 1 or cardinality(images) >= 1));

------------------------------------------------------------------ reviews
-- What this customer still owes the service page: finished hires without a rating+review, whether a hire is
-- running right now (the Hire button stays disabled only while one is), and which reviews are theirs.
create or replace function public.api_review_viewer_state(p_user uuid, p_service bigint) returns jsonb
language sql stable set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'ongoing', exists (select 1 from public.bookings b
                        where b.customer_id = p_user and b.service_id = p_service and b.status = 'Ongoing'),
    'pending', coalesce((select jsonb_agg(jsonb_build_object(
                           'bookingId', b.id, 'ref', b.ref,
                           'completedAt', coalesce(b.completed_at, b.created_at), 'rated', r.stars)
                         order by coalesce(b.completed_at, b.created_at) desc)
                           from public.bookings b
                           left join public.reviews r on r.booking_id = b.id
                          where b.customer_id = p_user and b.service_id = p_service and b.status = 'Completed'
                            and (r.id is null or r.comment is null)), '[]'::jsonb),
    'mine', coalesce((select jsonb_agg(r.id order by r.id)
                        from public.reviews r
                       where r.service_id = p_service and r.author_id = p_user and r.comment is not null), '[]'::jsonb))
$$;

-- Rating and review together, in one transaction. If the review part fails, the rating is rolled back too.
-- A hire that is already rated (but has no comment yet) keeps its rating and only gets the comment.
create or replace function public.api_rate_and_review(p_user uuid, p_booking uuid, p_stars int, p_text text,
                                                      p_images jsonb default '[]'::jsonb) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
begin
  if char_length(btrim(coalesce(p_text, ''))) = 0 then
    perform public.sl_err('invalid', 'Write your review (up to 2000 characters).');
  end if;
  if not exists (select 1 from public.reviews where booking_id = p_booking and author_id = p_user) then
    perform public.api_rate_booking(p_user, p_booking, p_stars);
  end if;
  return public.api_review_booking(p_user, p_booking, null, p_text, p_images);
end $$;

-- Only the author can edit. A review an admin removed cannot be edited back to life.
create or replace function public.api_edit_review(p_user uuid, p_review bigint, p_text text,
                                                  p_images jsonb default null, p_stars int default null) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare r public.reviews; v_text text := btrim(coalesce(p_text, '')); v_images text[];
begin
  select * into r from public.reviews where id = p_review for update;
  if not found or r.author_id is distinct from p_user then perform public.sl_err('not_found', 'Review not found.'); end if;
  if r.comment like 'This review was removed by SkillLink%' then
    perform public.sl_err('conflict', 'This review was removed and cannot be edited.');
  end if;
  if v_text = '' or char_length(v_text) > 2000 then perform public.sl_err('invalid', 'Write your review (up to 2000 characters).'); end if;
  if p_stars is not null and (p_stars < 1 or p_stars > 5) then perform public.sl_err('invalid', 'Choose a rating from 1 to 5.'); end if;
  if p_images is not null then
    select coalesce(array_agg(e), '{}') into v_images from jsonb_array_elements_text(p_images) e;
    if cardinality(v_images) > 4 then perform public.sl_err('invalid', 'You can attach up to 4 images.'); end if;
  end if;

  update public.reviews
     set comment = v_text, images = coalesce(v_images, images), stars = coalesce(p_stars, stars),
         commented_at = coalesce(commented_at, now()), edited_at = now()
   where id = p_review;
  return jsonb_build_object('id', r.id, 'stars', coalesce(p_stars, r.stars), 'comment', v_text,
                            'images', to_jsonb(coalesce(v_images, r.images)), 'edited', true);
end $$;

-- Deleting removes the rating and the comment. The finished hire is then unrated again, so the prompt on the
-- service page comes back and the customer can leave a new one.
create or replace function public.api_delete_review(p_user uuid, p_review bigint) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare r public.reviews;
begin
  select * into r from public.reviews where id = p_review for update;
  if not found or r.author_id is distinct from p_user then perform public.sl_err('not_found', 'Review not found.'); end if;
  -- reports about this review (table exists once abusive-review reporting is installed) go with it
  begin
    if to_regclass('public.review_reports') is not null then
      execute 'delete from public.review_reports where review_id = $1' using p_review;
    end if;
  exception when undefined_column or undefined_table then null;
  end;
  delete from public.reviews where id = p_review;      -- the rating trigger recalculates the service's average
  return jsonb_build_object('ok', true, 'bookingId', r.booking_id);
end $$;

------------------------------------------------------------------ chat photos
create or replace function public.api_chat_list(p_user uuid) returns jsonb
language sql stable set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'userId', o.other_id,
           'name', public.sl_display_name(o.other_id),
           'avatar', (select avatar_url from public.profiles where id = o.other_id),
           'isProvider', exists (select 1 from public.providers where user_id = o.other_id),
           'lastText', case when btrim(lm.body) = '' and cardinality(lm.images) > 0 then 'Photo' else lm.body end,
           'lastMine', lm.sender_id = p_user, 'lastAt', lm.created_at,
           'unread', (select count(*) from public.messages m
                       where m.conversation_id = o.id and m.sender_id <> p_user and m.read_at is null))
           order by lm.created_at desc), '[]'::jsonb)
  from (select c.id, case when c.user_a = p_user then c.user_b else c.user_a end as other_id
          from public.conversations c where p_user in (c.user_a, c.user_b)) o
  join lateral (select m.body, m.images, m.sender_id, m.created_at from public.messages m
                 where m.conversation_id = o.id order by m.id desc limit 1) lm on true
$$;

create or replace function public.api_chat_messages(p_user uuid, p_other uuid, p_after bigint default 0) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare v_conv uuid;
begin
  if not exists (select 1 from public.profiles where id = p_other) then
    perform public.sl_err('not_found', 'That person does not exist.');
  end if;
  v_conv := public.sl_conversation(p_user, p_other, false);
  if v_conv is not null then
    update public.messages set read_at = now()
     where conversation_id = v_conv and sender_id <> p_user and read_at is null;
  end if;
  return jsonb_build_object(
    'with', jsonb_build_object('userId', p_other, 'name', public.sl_display_name(p_other),
                               'avatar', (select avatar_url from public.profiles where id = p_other),
                               'isProvider', exists (select 1 from public.providers where user_id = p_other)),
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'mine', m.sender_id = p_user,
                                                              'text', m.body, 'images', to_jsonb(m.images),
                                                              'createdAt', m.created_at) order by m.id)
                            from (select * from public.messages
                                   where conversation_id = v_conv and id > coalesce(p_after, 0)
                                   order by id desc limit 200) m), '[]'::jsonb));
end $$;

drop function if exists public.api_chat_send(uuid, uuid, text);
create or replace function public.api_chat_send(p_user uuid, p_other uuid, p_text text,
                                                p_images jsonb default '[]'::jsonb) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare v_conv uuid; v_text text := btrim(coalesce(p_text, '')); m public.messages; v_images text[];
begin
  if p_other = p_user then perform public.sl_err('invalid', 'You cannot message yourself.'); end if;
  if not exists (select 1 from public.profiles where id = p_other) then
    perform public.sl_err('not_found', 'That person does not exist.');
  end if;
  select coalesce(array_agg(e), '{}') into v_images from jsonb_array_elements_text(coalesce(p_images, '[]'::jsonb)) e;
  if cardinality(v_images) > 4 then perform public.sl_err('invalid', 'You can attach up to 4 images.'); end if;
  if char_length(v_text) > 2000 or (v_text = '' and cardinality(v_images) = 0) then
    perform public.sl_err('invalid', 'Write a message (up to 2000 characters) or attach a photo.');
  end if;

  v_conv := public.sl_conversation(p_user, p_other, true);
  insert into public.messages (conversation_id, sender_id, body, images) values (v_conv, p_user, v_text, v_images)
  returning * into m;
  update public.conversations set last_message_at = now() where id = v_conv;
  perform public.sl_notify(p_other, 'New message',
    public.sl_display_name(p_user) || case when v_text = '' then ' sent you a photo.' else ' sent you a message.' end,
    'message-circle', 'chat:' || p_user);
  return jsonb_build_object('id', m.id, 'mine', true, 'text', m.body, 'images', to_jsonb(m.images), 'createdAt', m.created_at);
end $$;

-- SkillLink migration: profile skills, in-demand services (full list) and an optional request location.
-- Run once in the Supabase SQL editor. Safe to run again.
-- It adds one column and new functions, and replaces ONE existing function: api_create_request (only the location rule changes).

------------------------------------------------------------------ profile skills
-- Skills belong to the person's profile. When someone becomes a provider, the skills they enter in that form are saved here,
-- so they show on their profile page and on their public provider page.
alter table public.profiles add column if not exists skills text[] not null default '{}';

-- Trims, removes duplicates (ignoring case), keeps the first 12 and cuts each one to 40 characters. Same rules as service skills.
create or replace function public.sl_clean_skills(p_skills jsonb) returns text[]
language sql immutable as $$
  select coalesce(array_agg(y.k order by y.n), '{}')
    from (select d.k, d.n
            from (select distinct on (lower(btrim(e))) left(btrim(e), 40) as k, n
                    from jsonb_array_elements_text(
                           case when jsonb_typeof(p_skills) = 'array' then p_skills else '[]'::jsonb end
                         ) with ordinality as t(e, n)
                   where btrim(e) <> ''
                   order by lower(btrim(e)), n) d
           order by d.n limit 12) y
$$;

create or replace function public.api_profile_skills(p_user uuid) returns jsonb
language sql stable set search_path = public, pg_temp as $$
  select coalesce((select to_jsonb(p.skills) from public.profiles p where p.id = p_user), '[]'::jsonb)
$$;

create or replace function public.api_set_profile_skills(p_user uuid, p_skills jsonb) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare v text[];
begin
  v := public.sl_clean_skills(p_skills);
  update public.profiles set skills = v where id = p_user;
  if not found then perform public.sl_err('unauthorized', 'Account not found.'); end if;
  return to_jsonb(v);
end $$;

------------------------------------------------------------------ in-demand services
-- Every service customers asked for in the "Request a service" form. Requests are grouped by name (ignoring case and extra
-- spaces) and every request counts, so "count" is the number of requests for that service.
create or replace function public.api_demand_all(p_limit int default 500) returns jsonb
language sql stable set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'name', t.nm, 'category', t.cat, 'count', t.cnt, 'count30', t.c30,
           'avgBudget', coalesce(round(t.ab), 0), 'lastAt', t.last_at)
         order by t.cnt desc, t.last_at desc, t.nm), '[]'::jsonb)
  from (select (array_agg(btrim(r.name) order by r.id))[1]        as nm,
               (array_agg(r.category order by r.id desc))[1]      as cat,
               count(*)                                           as cnt,
               count(*) filter (where r.created_at > now() - interval '30 days') as c30,
               avg(nullif(r.budget, 0))                           as ab,
               max(r.created_at)                                  as last_at
          from public.service_requests r
         where public.sl_norm(r.name) <> ''
         group by public.sl_norm(r.name)
         order by count(*) desc, max(r.created_at) desc
         limit greatest(1, least(coalesce(p_limit, 500), 1000))) t
$$;

-- How many different services were requested, and how many requests that is in total.
create or replace function public.api_demand_totals() returns jsonb
language sql stable set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'services', count(distinct public.sl_norm(r.name)),
    'requests', count(*),
    'last30',   count(*) filter (where r.created_at > now() - interval '30 days'))
  from public.service_requests r
  where public.sl_norm(r.name) <> ''
$$;

------------------------------------------------------------------ request a service: location is optional
-- The old rule (location must not be empty) was a check constraint, so find it by what it checks and drop it.
do $$
declare c record;
begin
  for c in select conname from pg_constraint
            where conrelid = 'public.service_requests'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) ilike '%location%'
  loop
    execute format('alter table public.service_requests drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.service_requests alter column location set default '';

create or replace function public.api_create_request(p_user uuid, p_data jsonb) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare
  v_name text := btrim(coalesce(p_data->>'name', ''));
  v_cat text := btrim(coalesce(p_data->>'category', ''));
  v_loc text := btrim(coalesce(p_data->>'location', ''));
  v_desc text := btrim(coalesce(p_data->>'description', ''));
  v_budget int := 0;
  q public.service_requests;
begin
  if char_length(v_name) < 2 or char_length(v_name) > 120 then perform public.sl_err('invalid', 'Enter the service you need.'); end if;
  if not exists (select 1 from public.categories where name = v_cat) then perform public.sl_err('invalid', 'Choose a category.'); end if;
  if char_length(v_loc) > 200 then perform public.sl_err('invalid', 'The location can be at most 200 characters.'); end if;
  if v_desc = '' or char_length(v_desc) > 2000 then perform public.sl_err('invalid', 'Enter the details of your request.'); end if;
  begin
    v_budget := coalesce(nullif(p_data->>'budget', '')::numeric, 0)::int;
  exception when others then
    perform public.sl_err('invalid', 'Budget must be a number.');
  end;
  if v_budget < 0 or v_budget > 10000000 then perform public.sl_err('invalid', 'Budget must be a number.'); end if;

  insert into public.service_requests (user_id, name, category, budget, location, description)
  values (p_user, v_name, v_cat, v_budget, v_loc, v_desc)
  returning * into q;

  perform public.sl_notify(p_user, 'Service request sent',
                           'We will notify you when a provider offers ' || v_name || '.', 'send');
  return jsonb_build_object('id', q.id, 'name', q.name, 'category', q.category, 'budget', q.budget,
                            'location', q.location, 'createdAt', q.created_at);
end $$;

-- ============================================================================
-- SkillLink migration: provider schedules, admin "all services", customer live
-- location, chat context for the moderator.
--
-- Safe to run more than once. It only ADDS things (a column, a table, new
-- functions); it does not redefine api_create_booking, api_provider_bookings,
-- api_track, sl_booking_json or sl_service_json, so nothing already working is
-- replaced. Run it in the Supabase SQL editor.
-- ============================================================================

-- ---------------------------------------------------------------- 1. schedule
-- The rule the provider picks in the "Become a provider" form:
--   {"mode":"weekly","days":[1,2,3,4,5]}        every week on these weekdays (0 = Sunday ... 6 = Saturday)
--   {"mode":"dates","dates":["2026-12-05", ...]} only on these specific dates
--   {"mode":"single","date":"2026-12-05"}        one specific day
-- Providers created before this migration have no rule; the old Weekdays / Weekends / Every day value is used instead.
alter table public.providers add column if not exists schedule jsonb;

-- "Custom" joins the three old availability words, for schedules that are not one of them.
do $$
declare c record;
begin
  for c in select conname from pg_constraint
            where conrelid = 'public.providers'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) ilike '%availability%'
  loop
    execute format('alter table public.providers drop constraint %I', c.conname);
  end loop;
  alter table public.providers add constraint providers_availability_check
    check (availability in ('Weekdays', 'Weekends', 'Every day', 'Custom'));
end $$;

create or replace function public.sl_schedule_from_legacy(p_avail text) returns jsonb
language sql immutable as $$
  select case p_avail
    when 'Weekends'  then '{"mode":"weekly","days":[0,6]}'::jsonb
    when 'Every day' then '{"mode":"weekly","days":[0,1,2,3,4,5,6]}'::jsonb
    else                  '{"mode":"weekly","days":[1,2,3,4,5]}'::jsonb
  end
$$;

-- Checks a rule and returns it in a clean, sorted form. Raises "invalid" when it makes no sense.
create or replace function public.sl_schedule_clean(p_rule jsonb, p_today date) returns jsonb
language plpgsql immutable set search_path = public, pg_temp as $$
declare v_mode text; v_days int[]; v_dates text[]; v_one text; d text; n int;
begin
  if p_rule is null or jsonb_typeof(p_rule) <> 'object' then
    perform public.sl_err('invalid', 'Choose when you are available.');
  end if;
  v_mode := p_rule->>'mode';

  if v_mode = 'weekly' then
    begin
      select coalesce(array_agg(distinct x::int order by x::int), '{}') into v_days
        from jsonb_array_elements_text(coalesce(p_rule->'days', '[]'::jsonb)) x;
    exception when others then
      perform public.sl_err('invalid', 'Choose the days of the week you are available.');
    end;
    if cardinality(v_days) = 0 or exists (select 1 from unnest(v_days) u where u < 0 or u > 6) then
      perform public.sl_err('invalid', 'Choose at least one day of the week.');
    end if;
    return jsonb_build_object('mode', 'weekly', 'days', to_jsonb(v_days));

  elsif v_mode = 'dates' then
    begin
      select coalesce(array_agg(distinct (x::date)::text order by (x::date)::text), '{}') into v_dates
        from jsonb_array_elements_text(coalesce(p_rule->'dates', '[]'::jsonb)) x;
    exception when others then
      perform public.sl_err('invalid', 'One of the dates is not valid.');
    end;
    n := cardinality(v_dates);
    if n = 0 then perform public.sl_err('invalid', 'Pick at least one date.'); end if;
    if n > 60 then perform public.sl_err('invalid', 'You can pick up to 60 dates.'); end if;
    foreach d in array v_dates loop
      if d::date < p_today then perform public.sl_err('invalid', 'Pick dates from today onward.'); end if;
      if d::date > p_today + 366 then perform public.sl_err('invalid', 'Pick dates within the next year.'); end if;
    end loop;
    return jsonb_build_object('mode', 'dates', 'dates', to_jsonb(v_dates));

  elsif v_mode = 'single' then
    begin
      v_one := (nullif(p_rule->>'date', '')::date)::text;
    exception when others then
      perform public.sl_err('invalid', 'That date is not valid.');
    end;
    if v_one is null then perform public.sl_err('invalid', 'Pick the day you are available.'); end if;
    if v_one::date < p_today then perform public.sl_err('invalid', 'Pick a day from today onward.'); end if;
    if v_one::date > p_today + 366 then perform public.sl_err('invalid', 'Pick a day within the next year.'); end if;
    return jsonb_build_object('mode', 'single', 'date', v_one);
  end if;

  perform public.sl_err('invalid', 'Choose when you are available.');
  return null;
end $$;

-- Is the provider free on this date?
create or replace function public.sl_schedule_open(p_rule jsonb, p_date date) returns boolean
language sql immutable as $$
  select case p_rule->>'mode'
    when 'weekly' then coalesce((p_rule->'days') @> to_jsonb(extract(dow from p_date)::int), false)
    when 'dates'  then coalesce((p_rule->'dates') @> to_jsonb(p_date::text), false)
    when 'single' then (p_rule->>'date') = p_date::text
    else false
  end
$$;

-- A short human label: "Weekdays", "Every week: Mon to Wed", "Dec 5, Dec 9 only", "Only on Fri, Dec 5, 2026".
create or replace function public.sl_schedule_label(p_rule jsonb, p_today date default null) returns text
language plpgsql immutable set search_path = public, pg_temp as $$
declare
  v_days int[]; v_names text[] := array['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  v_dates text[]; v_first int; v_last int; v_contig boolean; i int; v_txt text; v_n int;
begin
  case p_rule->>'mode'
    when 'weekly' then
      select array_agg(x::int order by x::int) into v_days from jsonb_array_elements_text(p_rule->'days') x;
      if v_days = array[1,2,3,4,5] then return 'Weekdays'; end if;
      if v_days = array[0,6] then return 'Weekends'; end if;
      if cardinality(v_days) = 7 then return 'Every day'; end if;
      v_first := v_days[1]; v_last := v_days[cardinality(v_days)];
      v_contig := cardinality(v_days) >= 3 and (v_last - v_first + 1) = cardinality(v_days);
      if v_contig then
        return 'Every week: ' || v_names[v_first + 1] || ' to ' || v_names[v_last + 1];
      end if;
      select string_agg(v_names[x + 1], ', ' order by x) into v_txt from unnest(v_days) x;
      return 'Every week: ' || v_txt;
    when 'dates' then
      select array_agg(x order by x) into v_dates from jsonb_array_elements_text(p_rule->'dates') x
       where p_today is null or x::date >= p_today;
      v_n := coalesce(cardinality(v_dates), 0);
      if v_n = 0 then return 'No upcoming dates'; end if;
      select string_agg(to_char(x::date, 'Mon FMDD'), ', ' order by x) into v_txt
        from (select x from unnest(v_dates) x order by x limit 4) s;
      return v_txt || case when v_n > 4 then ' +' || (v_n - 4) || ' more' else '' end || ' only';
    when 'single' then
      return 'Only on ' || to_char((p_rule->>'date')::date, 'Dy, Mon FMDD, YYYY');
    else return 'Not set';
  end case;
end $$;

create or replace function public.sl_provider_schedule(p_provider uuid) returns jsonb
language sql stable set search_path = public, pg_temp as $$
  select coalesce(pr.schedule, public.sl_schedule_from_legacy(pr.availability))
    from public.providers pr where pr.user_id = p_provider
$$;

-- What the page needs to show a provider's schedule.
create or replace function public.api_provider_schedule(p_provider uuid, p_today date default null) returns jsonb
language plpgsql stable set search_path = public, pg_temp as $$
declare v_rule jsonb; v_today date := coalesce(p_today, (now() at time zone 'Asia/Manila')::date);
begin
  v_rule := public.sl_provider_schedule(p_provider);
  if v_rule is null then return null; end if;
  return jsonb_build_object('schedule', v_rule, 'label', public.sl_schedule_label(v_rule, v_today));
end $$;

-- The provider saves a new schedule (also used right after registration).
create or replace function public.api_set_provider_schedule(p_user uuid, p_rule jsonb, p_today date default null) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare
  v_today date := coalesce(p_today, (now() at time zone 'Asia/Manila')::date);
  v_rule jsonb; v_avail text; v_days int[];
begin
  perform public.sl_require_provider(p_user);
  v_rule := public.sl_schedule_clean(p_rule, v_today);
  v_avail := 'Custom';
  if v_rule->>'mode' = 'weekly' then
    select array_agg(x::int order by x::int) into v_days from jsonb_array_elements_text(v_rule->'days') x;
    v_avail := case when v_days = array[1,2,3,4,5] then 'Weekdays'
                    when v_days = array[0,6] then 'Weekends'
                    when cardinality(v_days) = 7 then 'Every day'
                    else 'Custom' end;
  end if;
  update public.providers set schedule = v_rule, availability = v_avail, updated_at = now() where user_id = p_user;
  return jsonb_build_object('schedule', v_rule, 'label', public.sl_schedule_label(v_rule, v_today), 'availability', v_avail);
end $$;

-- Is this service's provider free on p_date? Also says which dates they ARE free on, so the page can offer "Reserve".
create or replace function public.api_check_availability(p_service bigint, p_date date, p_today date default null) returns jsonb
language plpgsql stable set search_path = public, pg_temp as $$
declare
  v_today date := coalesce(p_today, (now() at time zone 'Asia/Manila')::date);
  v_provider uuid; v_rule jsonb; v_open boolean; v_next date; v_up jsonb := '[]'::jsonb; d date; k int := 0;
begin
  select provider_id into v_provider from public.services where id = p_service and status = 'active';
  if v_provider is null then perform public.sl_err('not_found', 'That service is not available.'); end if;
  v_rule := public.sl_provider_schedule(v_provider);
  v_open := public.sl_schedule_open(v_rule, p_date);

  d := greatest(p_date, v_today);
  if not v_open then d := d + 1; end if;           -- unavailable on p_date: look for the first day AFTER it
  for i in 0..400 loop
    if public.sl_schedule_open(v_rule, d + i) then
      if v_next is null then v_next := d + i; end if;
      v_up := v_up || to_jsonb((d + i)::text);
      k := k + 1;
      exit when k >= 3;
    end if;
  end loop;

  return jsonb_build_object('available', v_open, 'schedule', v_rule, 'label', public.sl_schedule_label(v_rule, v_today),
                            'nextDate', case when v_open then p_date::text else v_next::text end,
                            'upcoming', v_up);
end $$;

-- --------------------------------------------------- 2. admin: every service
create or replace function public.api_admin_services(p_admin uuid) returns jsonb
language plpgsql stable set search_path = public, pg_temp as $$
begin
  perform public.sl_assert_admin(p_admin);
  return jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', s.id, 'name', s.name, 'category', s.category, 'price', s.price, 'unit', s.unit, 'status', s.status,
          'rating', s.rating_avg, 'reviews', s.rating_count, 'providerId', s.provider_id, 'provider', pr.full_name,
          'location', nullif(concat_ws(', ', nullif(pr.city, ''), nullif(pr.province, '')), ''),
          'availability', pr.availability,
          'hired', (select count(*) from public.bookings b where b.service_id = s.id and b.status in ('Ongoing', 'Completed')),
          'completed', (select count(*) from public.bookings b where b.service_id = s.id and b.status = 'Completed'),
          'createdAt', s.created_at, 'removedAt', s.removed_at)
        order by s.created_at desc, s.id desc)
      from (select * from public.services order by created_at desc, id desc limit 2000) s
      join public.providers pr on pr.user_id = s.provider_id), '[]'::jsonb),
    'totals', jsonb_build_object(
      'all',     (select count(*) from public.services),
      'active',  (select count(*) from public.services where status = 'active'),
      'removed', (select count(*) from public.services where status = 'removed'),
      'deleted', (select count(*) from public.services where status = 'deleted')));
end $$;

-- ---------------------------------------- 3. the customer's live location
-- Only the latest point is kept (no history), only while the booking is Ongoing, and only the two people on the
-- booking can read it.
create table if not exists public.booking_customer_locations (
  booking_id uuid primary key references public.bookings (id) on delete cascade,
  lat        double precision not null check (lat between -90 and 90),
  lng        double precision not null check (lng between -180 and 180),
  accuracy   real,
  updated_at timestamptz not null default now()
);
alter table public.booking_customer_locations enable row level security;   -- no policies: only the server (service role) can touch it

create or replace function public.api_post_customer_location(p_user uuid, p_booking uuid, p_lat double precision,
                                                             p_lng double precision, p_accuracy real default null) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare b public.bookings;
begin
  select * into b from public.bookings where id = p_booking and customer_id = p_user for update;
  if not found then perform public.sl_err('not_found', 'Booking not found.'); end if;
  if b.status <> 'Ongoing' then perform public.sl_err('conflict', 'This job is not ongoing.'); end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    perform public.sl_err('invalid', 'Location is not valid.');
  end if;
  insert into public.booking_customer_locations (booking_id, lat, lng, accuracy, updated_at)
  values (p_booking, p_lat, p_lng, p_accuracy, now())
  on conflict (booking_id) do update
    set lat = excluded.lat, lng = excluded.lng, accuracy = excluded.accuracy, updated_at = now();
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.api_stop_customer_location(p_user uuid, p_booking uuid) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from public.bookings where id = p_booking and customer_id = p_user) then
    perform public.sl_err('not_found', 'Booking not found.');
  end if;
  delete from public.booking_customer_locations where booking_id = p_booking;
  return jsonb_build_object('ok', true);
end $$;

-- Extra tracking facts that api_track does not carry: which side the caller is, and the customer's position.
create or replace function public.api_track_extra(p_user uuid, p_booking uuid) returns jsonb
language plpgsql stable set search_path = public, pg_temp as $$
declare b public.bookings; c record;
begin
  select * into b from public.bookings where id = p_booking and (customer_id = p_user or provider_id = p_user);
  if not found then perform public.sl_err('not_found', 'Booking not found.'); end if;
  select lat, lng, updated_at into c from public.booking_customer_locations where booking_id = p_booking;
  return jsonb_build_object(
    'role', case when b.provider_id = p_user then 'provider' else 'customer' end,
    'customerName', b.customer_name,
    'customer', case when b.status = 'Ongoing' and c.lat is not null
                     then jsonb_build_object('lat', c.lat, 'lng', c.lng,
                                             'ageSeconds', floor(extract(epoch from (now() - c.updated_at)))::int) end);
end $$;

-- When a booking stops being Ongoing, the customer's position is erased.
create or replace function public.sl_clear_customer_location() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if new.status <> 'Ongoing' then delete from public.booking_customer_locations where booking_id = new.id; end if;
  return new;
end $$;
drop trigger if exists sl_bookings_clear_customer_location on public.bookings;
create trigger sl_bookings_clear_customer_location after update of status on public.bookings
  for each row when (old.status is distinct from new.status) execute function public.sl_clear_customer_location();

-- ------------------------------------------- 4. chat context for the moderator
-- The last few messages of a conversation, WITHOUT marking anything as read (api_chat_messages does that).
create or replace function public.api_chat_context(p_user uuid, p_other uuid, p_limit int default 4) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare v_conv uuid := public.sl_conversation(p_user, p_other, false);
begin
  if v_conv is null then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('mine', t.sender_id = p_user, 'text', left(t.body, 400)) order by t.id)
      from (select * from public.messages
             where conversation_id = v_conv and btrim(coalesce(body, '')) <> ''
             order by id desc limit least(greatest(coalesce(p_limit, 4), 1), 8)) t), '[]'::jsonb);
end $$;


-- ============================================================================
-- SkillLink migration: provider schedules, admin "all services", customer live
-- location, chat context for the moderator.
--
-- Safe to run more than once. It only ADDS things (a column, a table, new
-- functions); it does not redefine api_create_booking, api_provider_bookings,
-- api_track, sl_booking_json or sl_service_json, so nothing already working is
-- replaced. Run it in the Supabase SQL editor.
-- ============================================================================

-- ---------------------------------------------------------------- 1. schedule
-- The rule the provider picks in the "Become a provider" form:
--   {"mode":"weekly","days":[1,2,3,4,5]}        every week on these weekdays (0 = Sunday ... 6 = Saturday)
--   {"mode":"dates","dates":["2026-12-05", ...]} only on these specific dates
--   {"mode":"single","date":"2026-12-05"}        one specific day
-- Providers created before this migration have no rule; the old Weekdays / Weekends / Every day value is used instead.
alter table public.providers add column if not exists schedule jsonb;

-- "Custom" joins the three old availability words, for schedules that are not one of them.
do $$
declare c record;
begin
  for c in select conname from pg_constraint
            where conrelid = 'public.providers'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) ilike '%availability%'
  loop
    execute format('alter table public.providers drop constraint %I', c.conname);
  end loop;
  alter table public.providers add constraint providers_availability_check
    check (availability in ('Weekdays', 'Weekends', 'Every day', 'Custom'));
end $$;

create or replace function public.sl_schedule_from_legacy(p_avail text) returns jsonb
language sql immutable as $$
  select case p_avail
    when 'Weekends'  then '{"mode":"weekly","days":[0,6]}'::jsonb
    when 'Every day' then '{"mode":"weekly","days":[0,1,2,3,4,5,6]}'::jsonb
    else                  '{"mode":"weekly","days":[1,2,3,4,5]}'::jsonb
  end
$$;

-- Checks a rule and returns it in a clean, sorted form. Raises "invalid" when it makes no sense.
create or replace function public.sl_schedule_clean(p_rule jsonb, p_today date) returns jsonb
language plpgsql immutable set search_path = public, pg_temp as $$
declare v_mode text; v_days int[]; v_dates text[]; v_one text; d text; n int;
begin
  if p_rule is null or jsonb_typeof(p_rule) <> 'object' then
    perform public.sl_err('invalid', 'Choose when you are available.');
  end if;
  v_mode := p_rule->>'mode';

  if v_mode = 'weekly' then
    begin
      select coalesce(array_agg(distinct x::int order by x::int), '{}') into v_days
        from jsonb_array_elements_text(coalesce(p_rule->'days', '[]'::jsonb)) x;
    exception when others then
      perform public.sl_err('invalid', 'Choose the days of the week you are available.');
    end;
    if cardinality(v_days) = 0 or exists (select 1 from unnest(v_days) u where u < 0 or u > 6) then
      perform public.sl_err('invalid', 'Choose at least one day of the week.');
    end if;
    return jsonb_build_object('mode', 'weekly', 'days', to_jsonb(v_days));

  elsif v_mode = 'dates' then
    begin
      select coalesce(array_agg(distinct (x::date)::text order by (x::date)::text), '{}') into v_dates
        from jsonb_array_elements_text(coalesce(p_rule->'dates', '[]'::jsonb)) x;
    exception when others then
      perform public.sl_err('invalid', 'One of the dates is not valid.');
    end;
    n := cardinality(v_dates);
    if n = 0 then perform public.sl_err('invalid', 'Pick at least one date.'); end if;
    if n > 60 then perform public.sl_err('invalid', 'You can pick up to 60 dates.'); end if;
    foreach d in array v_dates loop
      if d::date < p_today then perform public.sl_err('invalid', 'Pick dates from today onward.'); end if;
      if d::date > p_today + 366 then perform public.sl_err('invalid', 'Pick dates within the next year.'); end if;
    end loop;
    return jsonb_build_object('mode', 'dates', 'dates', to_jsonb(v_dates));

  elsif v_mode = 'single' then
    begin
      v_one := (nullif(p_rule->>'date', '')::date)::text;
    exception when others then
      perform public.sl_err('invalid', 'That date is not valid.');
    end;
    if v_one is null then perform public.sl_err('invalid', 'Pick the day you are available.'); end if;
    if v_one::date < p_today then perform public.sl_err('invalid', 'Pick a day from today onward.'); end if;
    if v_one::date > p_today + 366 then perform public.sl_err('invalid', 'Pick a day within the next year.'); end if;
    return jsonb_build_object('mode', 'single', 'date', v_one);
  end if;

  perform public.sl_err('invalid', 'Choose when you are available.');
  return null;
end $$;

-- Is the provider free on this date?
create or replace function public.sl_schedule_open(p_rule jsonb, p_date date) returns boolean
language sql immutable as $$
  select case p_rule->>'mode'
    when 'weekly' then coalesce((p_rule->'days') @> to_jsonb(extract(dow from p_date)::int), false)
    when 'dates'  then coalesce((p_rule->'dates') @> to_jsonb(p_date::text), false)
    when 'single' then (p_rule->>'date') = p_date::text
    else false
  end
$$;

-- A short human label: "Weekdays", "Every week: Mon to Wed", "Dec 5, Dec 9 only", "Only on Fri, Dec 5, 2026".
create or replace function public.sl_schedule_label(p_rule jsonb, p_today date default null) returns text
language plpgsql immutable set search_path = public, pg_temp as $$
declare
  v_days int[]; v_names text[] := array['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  v_dates text[]; v_first int; v_last int; v_contig boolean; i int; v_txt text; v_n int;
begin
  case p_rule->>'mode'
    when 'weekly' then
      select array_agg(x::int order by x::int) into v_days from jsonb_array_elements_text(p_rule->'days') x;
      if v_days = array[1,2,3,4,5] then return 'Weekdays'; end if;
      if v_days = array[0,6] then return 'Weekends'; end if;
      if cardinality(v_days) = 7 then return 'Every day'; end if;
      v_first := v_days[1]; v_last := v_days[cardinality(v_days)];
      v_contig := cardinality(v_days) >= 3 and (v_last - v_first + 1) = cardinality(v_days);
      if v_contig then
        return 'Every week: ' || v_names[v_first + 1] || ' to ' || v_names[v_last + 1];
      end if;
      select string_agg(v_names[x + 1], ', ' order by x) into v_txt from unnest(v_days) x;
      return 'Every week: ' || v_txt;
    when 'dates' then
      select array_agg(x order by x) into v_dates from jsonb_array_elements_text(p_rule->'dates') x
       where p_today is null or x::date >= p_today;
      v_n := coalesce(cardinality(v_dates), 0);
      if v_n = 0 then return 'No upcoming dates'; end if;
      select string_agg(to_char(x::date, 'Mon FMDD'), ', ' order by x) into v_txt
        from (select x from unnest(v_dates) x order by x limit 4) s;
      return v_txt || case when v_n > 4 then ' +' || (v_n - 4) || ' more' else '' end || ' only';
    when 'single' then
      return 'Only on ' || to_char((p_rule->>'date')::date, 'Dy, Mon FMDD, YYYY');
    else return 'Not set';
  end case;
end $$;

create or replace function public.sl_provider_schedule(p_provider uuid) returns jsonb
language sql stable set search_path = public, pg_temp as $$
  select coalesce(pr.schedule, public.sl_schedule_from_legacy(pr.availability))
    from public.providers pr where pr.user_id = p_provider
$$;

-- What the page needs to show a provider's schedule.
create or replace function public.api_provider_schedule(p_provider uuid, p_today date default null) returns jsonb
language plpgsql stable set search_path = public, pg_temp as $$
declare v_rule jsonb; v_today date := coalesce(p_today, (now() at time zone 'Asia/Manila')::date);
begin
  v_rule := public.sl_provider_schedule(p_provider);
  if v_rule is null then return null; end if;
  return jsonb_build_object('schedule', v_rule, 'label', public.sl_schedule_label(v_rule, v_today));
end $$;

-- The provider saves a new schedule (also used right after registration).
create or replace function public.api_set_provider_schedule(p_user uuid, p_rule jsonb, p_today date default null) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare
  v_today date := coalesce(p_today, (now() at time zone 'Asia/Manila')::date);
  v_rule jsonb; v_avail text; v_days int[];
begin
  perform public.sl_require_provider(p_user);
  v_rule := public.sl_schedule_clean(p_rule, v_today);
  v_avail := 'Custom';
  if v_rule->>'mode' = 'weekly' then
    select array_agg(x::int order by x::int) into v_days from jsonb_array_elements_text(v_rule->'days') x;
    v_avail := case when v_days = array[1,2,3,4,5] then 'Weekdays'
                    when v_days = array[0,6] then 'Weekends'
                    when cardinality(v_days) = 7 then 'Every day'
                    else 'Custom' end;
  end if;
  update public.providers set schedule = v_rule, availability = v_avail, updated_at = now() where user_id = p_user;
  return jsonb_build_object('schedule', v_rule, 'label', public.sl_schedule_label(v_rule, v_today), 'availability', v_avail);
end $$;

-- Is this service's provider free on p_date? Also says which dates they ARE free on, so the page can offer "Reserve".
create or replace function public.api_check_availability(p_service bigint, p_date date, p_today date default null) returns jsonb
language plpgsql stable set search_path = public, pg_temp as $$
declare
  v_today date := coalesce(p_today, (now() at time zone 'Asia/Manila')::date);
  v_provider uuid; v_rule jsonb; v_open boolean; v_next date; v_up jsonb := '[]'::jsonb; d date; k int := 0;
begin
  select provider_id into v_provider from public.services where id = p_service and status = 'active';
  if v_provider is null then perform public.sl_err('not_found', 'That service is not available.'); end if;
  v_rule := public.sl_provider_schedule(v_provider);
  v_open := public.sl_schedule_open(v_rule, p_date);

  d := greatest(p_date, v_today);
  if not v_open then d := d + 1; end if;           -- unavailable on p_date: look for the first day AFTER it
  for i in 0..400 loop
    if public.sl_schedule_open(v_rule, d + i) then
      if v_next is null then v_next := d + i; end if;
      v_up := v_up || to_jsonb((d + i)::text);
      k := k + 1;
      exit when k >= 3;
    end if;
  end loop;

  return jsonb_build_object('available', v_open, 'schedule', v_rule, 'label', public.sl_schedule_label(v_rule, v_today),
                            'nextDate', case when v_open then p_date::text else v_next::text end,
                            'upcoming', v_up);
end $$;

-- --------------------------------------------------- 2. admin: every service
create or replace function public.api_admin_services(p_admin uuid) returns jsonb
language plpgsql stable set search_path = public, pg_temp as $$
begin
  perform public.sl_assert_admin(p_admin);
  return jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', s.id, 'name', s.name, 'category', s.category, 'price', s.price, 'unit', s.unit, 'status', s.status,
          'rating', s.rating_avg, 'reviews', s.rating_count, 'providerId', s.provider_id, 'provider', pr.full_name,
          'location', nullif(concat_ws(', ', nullif(pr.city, ''), nullif(pr.province, '')), ''),
          'availability', pr.availability,
          'hired', (select count(*) from public.bookings b where b.service_id = s.id and b.status in ('Ongoing', 'Completed')),
          'completed', (select count(*) from public.bookings b where b.service_id = s.id and b.status = 'Completed'),
          'createdAt', s.created_at, 'removedAt', s.removed_at)
        order by s.created_at desc, s.id desc)
      from (select * from public.services order by created_at desc, id desc limit 2000) s
      join public.providers pr on pr.user_id = s.provider_id), '[]'::jsonb),
    'totals', jsonb_build_object(
      'all',     (select count(*) from public.services),
      'active',  (select count(*) from public.services where status = 'active'),
      'removed', (select count(*) from public.services where status = 'removed'),
      'deleted', (select count(*) from public.services where status = 'deleted')));
end $$;

-- ---------------------------------------- 3. the customer's live location
-- Only the latest point is kept (no history), only while the booking is Ongoing, and only the two people on the
-- booking can read it.
create table if not exists public.booking_customer_locations (
  booking_id uuid primary key references public.bookings (id) on delete cascade,
  lat        double precision not null check (lat between -90 and 90),
  lng        double precision not null check (lng between -180 and 180),
  accuracy   real,
  updated_at timestamptz not null default now()
);
alter table public.booking_customer_locations enable row level security;   -- no policies: only the server (service role) can touch it

create or replace function public.api_post_customer_location(p_user uuid, p_booking uuid, p_lat double precision,
                                                             p_lng double precision, p_accuracy real default null) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare b public.bookings;
begin
  select * into b from public.bookings where id = p_booking and customer_id = p_user for update;
  if not found then perform public.sl_err('not_found', 'Booking not found.'); end if;
  if b.status <> 'Ongoing' then perform public.sl_err('conflict', 'This job is not ongoing.'); end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    perform public.sl_err('invalid', 'Location is not valid.');
  end if;
  insert into public.booking_customer_locations (booking_id, lat, lng, accuracy, updated_at)
  values (p_booking, p_lat, p_lng, p_accuracy, now())
  on conflict (booking_id) do update
    set lat = excluded.lat, lng = excluded.lng, accuracy = excluded.accuracy, updated_at = now();
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.api_stop_customer_location(p_user uuid, p_booking uuid) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from public.bookings where id = p_booking and customer_id = p_user) then
    perform public.sl_err('not_found', 'Booking not found.');
  end if;
  delete from public.booking_customer_locations where booking_id = p_booking;
  return jsonb_build_object('ok', true);
end $$;

-- Extra tracking facts that api_track does not carry: which side the caller is, and the customer's position.
create or replace function public.api_track_extra(p_user uuid, p_booking uuid) returns jsonb
language plpgsql stable set search_path = public, pg_temp as $$
declare b public.bookings; c record;
begin
  select * into b from public.bookings where id = p_booking and (customer_id = p_user or provider_id = p_user);
  if not found then perform public.sl_err('not_found', 'Booking not found.'); end if;
  select lat, lng, updated_at into c from public.booking_customer_locations where booking_id = p_booking;
  return jsonb_build_object(
    'role', case when b.provider_id = p_user then 'provider' else 'customer' end,
    'customerName', b.customer_name,
    'customer', case when b.status = 'Ongoing' and c.lat is not null
                     then jsonb_build_object('lat', c.lat, 'lng', c.lng,
                                             'ageSeconds', floor(extract(epoch from (now() - c.updated_at)))::int) end);
end $$;

-- When a booking stops being Ongoing, the customer's position is erased.
create or replace function public.sl_clear_customer_location() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if new.status <> 'Ongoing' then delete from public.booking_customer_locations where booking_id = new.id; end if;
  return new;
end $$;
drop trigger if exists sl_bookings_clear_customer_location on public.bookings;
create trigger sl_bookings_clear_customer_location after update of status on public.bookings
  for each row when (old.status is distinct from new.status) execute function public.sl_clear_customer_location();

-- ------------------------------------------- 4. chat context for the moderator
-- The last few messages of a conversation, WITHOUT marking anything as read (api_chat_messages does that).
create or replace function public.api_chat_context(p_user uuid, p_other uuid, p_limit int default 4) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare v_conv uuid := public.sl_conversation(p_user, p_other, false);
begin
  if v_conv is null then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('mine', t.sender_id = p_user, 'text', left(t.body, 400)) order by t.id)
      from (select * from public.messages
             where conversation_id = v_conv and btrim(coalesce(body, '')) <> ''
             order by id desc limit least(greatest(coalesce(p_limit, 4), 1), 8)) t), '[]'::jsonb);
end $$;

-- ---------------------------------------------- 5. service requests (approval flow)
-- EVERY hire starts as a request. Nothing is booked or charged until the provider accepts; accepting then creates a normal
-- booking through the existing api_create_booking (done by the server). A request for a day outside the provider's schedule
-- is flagged (outside_schedule) so the provider can see it, and the provider may still accept it.
create table if not exists public.booking_requests (
  id             uuid primary key default gen_random_uuid(),
  customer_id    uuid not null references public.profiles (id),
  customer_name  text not null default '',
  provider_id    uuid not null references public.providers (user_id),
  provider_name  text not null default '',
  service_id     bigint not null references public.services (id),
  service_name   text not null,
  unit           text not null,
  unit_price     numeric not null,
  qty            integer not null check (qty between 1 and 30),
  location       text not null,
  requested_date date not null,
  requested_time text not null check (requested_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  when_label     text not null,
  pay_method     text not null check (pay_method in ('gcash', 'maya', 'card', 'cash')),
  payload        jsonb not null,                       -- exactly what api_create_booking needs, used when the provider approves
  status         text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'cancelled', 'expired')),
  decline_reason text,
  outside_schedule boolean not null default false,       -- the day was outside the provider's schedule when the request was made
  booking_id     uuid references public.bookings (id) on delete set null,
  decided_at     timestamptz,
  created_at     timestamptz not null default now()
);
alter table public.booking_requests add column if not exists outside_schedule boolean not null default false;
create unique index if not exists booking_requests_one_pending on public.booking_requests (customer_id, service_id, requested_date) where status = 'pending';
create index if not exists booking_requests_provider_idx on public.booking_requests (provider_id, status, created_at desc);
create index if not exists booking_requests_customer_idx on public.booking_requests (customer_id, created_at desc);
alter table public.booking_requests enable row level security;   -- no policies: only the server (service role) can touch it

create or replace function public.sl_request_json(r public.booking_requests) returns jsonb
language sql immutable as $$
  select jsonb_build_object('id', r.id, 'status', r.status, 'service', r.service_name, 'serviceId', r.service_id,
    'provider', r.provider_name, 'providerId', r.provider_id, 'customer', r.customer_name, 'customerId', r.customer_id,
    'location', r.location, 'date', r.requested_date::text, 'time', r.requested_time, 'when', r.when_label, 'qty', r.qty,
    'unit', r.unit, 'unitPrice', r.unit_price, 'subtotal', r.unit_price * r.qty, 'method', r.pay_method,
    'declineReason', r.decline_reason, 'outsideSchedule', r.outside_schedule, 'bookingId', r.booking_id, 'createdAt', r.created_at, 'decidedAt', r.decided_at)
$$;

create or replace function public.sl_expire_booking_requests(p_today date) returns void
language sql set search_path = public, pg_temp as $$
  update public.booking_requests set status = 'expired', decided_at = now() where status = 'pending' and requested_date < p_today
$$;

create or replace function public.api_create_booking_request(p_user uuid, p_data jsonb, p_today date default null) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare
  v_today date := coalesce(p_today, (now() at time zone 'Asia/Manila')::date);
  s public.services; pr public.providers; r public.booking_requests;
  v_date date; v_time text := btrim(coalesce(p_data->>'time', '')); v_loc text := btrim(coalesce(p_data->>'location', ''));
  v_qty int; v_method text := lower(btrim(coalesce(p_data->>'method', '')));
  v_name text; v_payload jsonb; v_outside boolean;
begin
  begin
    select * into s from public.services where id = (p_data->>'serviceId')::bigint and status = 'active';
  exception when others then perform public.sl_err('invalid', 'Choose a service.'); end;
  if not found then perform public.sl_err('not_found', 'That service is not available.'); end if;
  select * into pr from public.providers where user_id = s.provider_id;
  if s.provider_id = p_user then perform public.sl_err('invalid', 'You cannot reserve your own service.'); end if;

  begin v_date := (p_data->>'date')::date; exception when others then perform public.sl_err('invalid', 'Choose a valid date.'); end;
  if v_date is null then perform public.sl_err('invalid', 'Choose a valid date.'); end if;
  if v_date < v_today then perform public.sl_err('invalid', 'Pick a date from today onward.'); end if;
  if v_date > v_today + 366 then perform public.sl_err('invalid', 'Pick a date within the next year.'); end if;
  if v_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then perform public.sl_err('invalid', 'Choose a valid time.'); end if;
  if char_length(v_loc) < 3 or char_length(v_loc) > 200 then perform public.sl_err('invalid', 'Enter the service location.'); end if;
  begin v_qty := coalesce(nullif(p_data->>'qty', '')::int, 1); exception when others then v_qty := 0; end;
  if v_qty < 1 or v_qty > 30 then perform public.sl_err('invalid', 'Quantity must be between 1 and 30.'); end if;
  if v_method not in ('gcash', 'maya', 'card', 'cash') then perform public.sl_err('invalid', 'Choose a payment method.'); end if;

  -- any day can be requested; a day the provider does not work is flagged for them
  v_outside := not coalesce(public.sl_schedule_open(public.sl_provider_schedule(s.provider_id), v_date), false);
  if (select count(*) from public.booking_requests where customer_id = p_user and status = 'pending') >= 10 then
    perform public.sl_err('conflict', 'You already have 10 requests waiting for an answer. Wait for a reply or cancel one first.');
  end if;

  select coalesce(name, '') into v_name from public.profiles where id = p_user;
  v_payload := jsonb_build_object('serviceId', s.id, 'location', v_loc, 'date', v_date::text, 'time', v_time, 'qty', v_qty, 'method', v_method,
                                  'lat', p_data->'lat', 'lng', p_data->'lng',
                                  'whenLabel', left(coalesce(p_data->>'whenLabel', ''), 80), 'tz', left(coalesce(p_data->>'tz', ''), 64));
  begin
    insert into public.booking_requests (customer_id, customer_name, provider_id, provider_name, service_id, service_name, unit, unit_price,
                                         qty, location, requested_date, requested_time, when_label, pay_method, payload, outside_schedule)
    values (p_user, v_name, s.provider_id, pr.full_name, s.id, s.name, s.unit, s.price, v_qty, v_loc, v_date, v_time,
            coalesce(nullif(left(coalesce(p_data->>'whenLabel', ''), 80), ''), v_date::text || ' ' || v_time), v_method, v_payload, v_outside)
    returning * into r;
  exception when unique_violation then
    perform public.sl_err('conflict', 'You already asked for this service on that day. Wait for the provider to answer.');
  end;
  insert into public.notifications (user_id, title, message, icon)
  values (s.provider_id, 'New service request',
          coalesce(nullif(v_name, ''), 'A client') || ' asked for ' || s.name || ' on ' || r.when_label
            || case when v_outside then ', a day outside your schedule' else '' end || '. Open Bookings to accept or decline.', 'bell');
  return public.sl_request_json(r);
end $$;

create or replace function public.api_my_booking_requests(p_user uuid, p_today date default null) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
begin
  perform public.sl_expire_booking_requests(coalesce(p_today, (now() at time zone 'Asia/Manila')::date));
  return coalesce((select jsonb_agg(public.sl_request_json(t) order by t.created_at desc)
                     from (select * from public.booking_requests where customer_id = p_user order by created_at desc limit 50) t), '[]'::jsonb);
end $$;

create or replace function public.api_provider_booking_requests(p_user uuid, p_today date default null) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
begin
  perform public.sl_require_provider(p_user);
  perform public.sl_expire_booking_requests(coalesce(p_today, (now() at time zone 'Asia/Manila')::date));
  return coalesce((select jsonb_agg(public.sl_request_json(t) order by (t.status = 'pending') desc, t.created_at desc)
                     from (select * from public.booking_requests where provider_id = p_user order by created_at desc limit 100) t), '[]'::jsonb);
end $$;

-- Step 1 of approving: take the request (atomic, so a double click cannot book twice) and hand the server what it needs to book.
create or replace function public.api_claim_booking_request(p_user uuid, p_id uuid, p_today date default null) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare r public.booking_requests; v_today date := coalesce(p_today, (now() at time zone 'Asia/Manila')::date);
begin
  perform public.sl_require_provider(p_user);
  select * into r from public.booking_requests where id = p_id and provider_id = p_user for update;
  if not found then perform public.sl_err('not_found', 'Request not found.'); end if;
  if r.status = 'cancelled' then perform public.sl_err('conflict', 'The client cancelled this request.'); end if;
  if r.status <> 'pending' then perform public.sl_err('conflict', 'This request was already answered.'); end if;
  if r.requested_date < v_today then perform public.sl_err('conflict', 'The requested day has already passed.'); end if;   -- the lists mark such requests "expired"

  update public.booking_requests set status = 'approved', decided_at = now() where id = r.id returning * into r;
  return jsonb_build_object('request', public.sl_request_json(r), 'customerId', r.customer_id, 'payload', r.payload);
end $$;

-- If creating the booking fails (for example the time has passed), the request goes back to waiting.
create or replace function public.api_release_booking_request(p_id uuid) returns void
language sql set search_path = public, pg_temp as $$
  update public.booking_requests set status = 'pending', decided_at = null where id = p_id and status = 'approved' and booking_id is null
$$;

create or replace function public.api_finish_booking_request(p_id uuid, p_booking uuid) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare r public.booking_requests;
begin
  update public.booking_requests set booking_id = p_booking where id = p_id and status = 'approved' returning * into r;
  if not found then perform public.sl_err('not_found', 'Request not found.'); end if;
  insert into public.notifications (user_id, title, message, icon)
  values (r.customer_id, 'Request accepted',
          r.provider_name || ' accepted your request for ' || r.service_name || ' on ' || r.when_label || '. It is now under Services I hired.', 'bell');
  return public.sl_request_json(r);
end $$;

create or replace function public.api_decline_booking_request(p_user uuid, p_id uuid, p_reason text default null) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare r public.booking_requests; v_reason text := nullif(left(btrim(coalesce(p_reason, '')), 200), '');
begin
  perform public.sl_require_provider(p_user);
  select * into r from public.booking_requests where id = p_id and provider_id = p_user for update;
  if not found then perform public.sl_err('not_found', 'Request not found.'); end if;
  if r.status = 'cancelled' then perform public.sl_err('conflict', 'The client cancelled this request.'); end if;
  if r.status <> 'pending' then perform public.sl_err('conflict', 'This request was already answered.'); end if;
  update public.booking_requests set status = 'declined', decline_reason = v_reason, decided_at = now() where id = r.id returning * into r;
  insert into public.notifications (user_id, title, message, icon)
  values (r.customer_id, 'Request declined',
          r.provider_name || ' could not take ' || r.service_name || ' on ' || r.when_label || '.' || coalesce(' Reason: ' || v_reason, '') || ' You can send a new request for another day.', 'bell');
  return public.sl_request_json(r);
end $$;

create or replace function public.api_cancel_booking_request(p_user uuid, p_id uuid) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare r public.booking_requests;
begin
  select * into r from public.booking_requests where id = p_id and customer_id = p_user for update;
  if not found then perform public.sl_err('not_found', 'Request not found.'); end if;
  if r.status <> 'pending' then perform public.sl_err('conflict', 'This request was already answered.'); end if;
  update public.booking_requests set status = 'cancelled', decided_at = now() where id = r.id returning * into r;
  insert into public.notifications (user_id, title, message, icon)
  values (r.provider_id, 'Service request cancelled',
          coalesce(nullif(r.customer_name, ''), 'The client') || ' cancelled the request for ' || r.service_name || ' on ' || r.when_label || '.', 'bell');
  return public.sl_request_json(r);
end $$;

-- SkillLink: "How can we improve SkillLink?" feedback
-- Run this once in the Supabase SQL editor (safe to run again).
--
-- What it adds
--   * public.feedback              one row per submission (signed in or not)
--   * api_submit_feedback          called by POST /api/feedback
--   * api_admin_feedback           called by GET  /api/admin/feedback        (admin dashboard, Feedback section)
--   * api_admin_feedback_status    called by POST /api/admin/feedback/:id/status
--
-- Like the rest of SkillLink, the browser never touches this table. Only the Node server does, with the service-role
-- key, so row level security is on and no policy is created.

create table if not exists public.feedback (
  id          bigint generated always as identity primary key,
  user_id     uuid references auth.users (id) on delete set null,
  email       text,
  topic       text not null default 'Other',
  rating      smallint check (rating between 1 and 5),
  message     text not null check (char_length(message) between 10 and 1500),
  page        text,
  status      text not null default 'new' check (status in ('new', 'reviewed', 'done')),
  created_at  timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users (id) on delete set null
);

create index if not exists feedback_created_idx on public.feedback (created_at desc);
create index if not exists feedback_status_idx  on public.feedback (status);

alter table public.feedback enable row level security;
revoke all on public.feedback from anon, authenticated;


-- ---------------------------------------------------------------- submit
create or replace function public.api_submit_feedback(p_user uuid, p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_message text := btrim(coalesce(p_data ->> 'message', ''));
  v_rating  smallint;
  v_id      bigint;
begin
  if char_length(v_message) < 10 or char_length(v_message) > 1500 then
    raise exception 'SL:invalid:Tell us a little more, between 10 and 1,500 characters.';
  end if;

  if coalesce(p_data ->> 'rating', '') <> '' then
    v_rating := (p_data ->> 'rating')::smallint;
    if v_rating not between 1 and 5 then
      raise exception 'SL:invalid:Choose a rating from 1 to 5.';
    end if;
  end if;

  insert into public.feedback (user_id, email, topic, rating, message, page)
  values (
    p_user,
    nullif(btrim(coalesce(p_data ->> 'email', '')), ''),
    coalesce(nullif(btrim(coalesce(p_data ->> 'topic', '')), ''), 'Other'),
    v_rating,
    v_message,
    nullif(btrim(coalesce(p_data ->> 'page', '')), '')
  )
  returning id into v_id;

  return jsonb_build_object('id', v_id);
end;
$$;


-- ---------------------------------------------------------------- admin: list
create or replace function public.api_admin_feedback(p_admin uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_items  jsonb;
  v_totals jsonb;
begin
  if not coalesce(public.api_is_admin(p_admin), false) then
    raise exception 'SL:forbidden:Admin access required.';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id',      f.id,
           'topic',   f.topic,
           'rating',  f.rating,
           'message', f.message,
           'email',   f.email,
           'signedIn', f.user_id is not null,
           'page',    f.page,
           'status',  f.status,
           'at',      f.created_at,
           'reviewedAt', f.reviewed_at
         ) order by f.created_at desc), '[]'::jsonb)
    into v_items
    from (select * from public.feedback order by created_at desc limit 1000) f;

  select jsonb_build_object(
           'all',       count(*),
           'new',       count(*) filter (where status = 'new'),
           'reviewed',  count(*) filter (where status = 'reviewed'),
           'done',      count(*) filter (where status = 'done'),
           'thisWeek',  count(*) filter (where created_at >= now() - interval '7 days'),
           'rated',     count(rating),
           'avgRating', coalesce(round(avg(rating)::numeric, 2), 0),
           'topics',    coalesce((
             select jsonb_agg(jsonb_build_object('topic', t.topic, 'count', t.n) order by t.n desc, t.topic)
               from (select topic, count(*) as n from public.feedback group by topic) t
           ), '[]'::jsonb)
         )
    into v_totals
    from public.feedback;

  return jsonb_build_object('items', v_items, 'totals', v_totals);
end;
$$;


-- ---------------------------------------------------------------- admin: mark new / reviewed / done
create or replace function public.api_admin_feedback_status(p_admin uuid, p_id bigint, p_status text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not coalesce(public.api_is_admin(p_admin), false) then
    raise exception 'SL:forbidden:Admin access required.';
  end if;
  if p_status not in ('new', 'reviewed', 'done') then
    raise exception 'SL:invalid:Unknown status.';
  end if;

  update public.feedback
     set status      = p_status,
         reviewed_at = case when p_status = 'new' then null else now() end,
         reviewed_by = case when p_status = 'new' then null else p_admin end
   where id = p_id;

  if not found then
    raise exception 'SL:not_found:That feedback no longer exists.';
  end if;

  return jsonb_build_object('id', p_id, 'status', p_status);
end;
$$;


-- ---------------------------------------------------------------- who may call them
-- Only the server (service role) calls these. A browser with the anon key must not.
revoke all on function public.api_submit_feedback(uuid, jsonb)        from public, anon, authenticated;
revoke all on function public.api_admin_feedback(uuid)                from public, anon, authenticated;
revoke all on function public.api_admin_feedback_status(uuid, bigint, text) from public, anon, authenticated;

grant execute on function public.api_submit_feedback(uuid, jsonb)        to service_role;
grant execute on function public.api_admin_feedback(uuid)                to service_role;
grant execute on function public.api_admin_feedback_status(uuid, bigint, text) to service_role;

-- WARNING: This schema is for context only and is not meant to be run.
-- Table order and constraints may not be valid for execution.

CREATE TABLE public.app_settings (
  key text NOT NULL,
  value text NOT NULL,
  CONSTRAINT app_settings_pkey PRIMARY KEY (key)
);
CREATE TABLE public.categories (
  name text NOT NULL,
  sort_order integer NOT NULL,
  blurb text NOT NULL,
  default_skills ARRAY NOT NULL DEFAULT '{}'::text[],
  CONSTRAINT categories_pkey PRIMARY KEY (name)
);
CREATE TABLE public.profiles (
  id uuid NOT NULL,
  email text NOT NULL,
  name text NOT NULL DEFAULT ''::text,
  age integer CHECK (age IS NULL OR age >= 1 AND age <= 120),
  contact text NOT NULL DEFAULT ''::text,
  location text NOT NULL DEFAULT ''::text,
  bio text NOT NULL DEFAULT ''::text CHECK (char_length(bio) <= 200),
  avatar_url text,
  is_admin boolean NOT NULL DEFAULT false,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  skills ARRAY NOT NULL DEFAULT '{}'::text[],
  CONSTRAINT profiles_pkey PRIMARY KEY (id),
  CONSTRAINT profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id)
);
CREATE TABLE public.providers (
  user_id uuid NOT NULL,
  full_name text NOT NULL CHECK (char_length(btrim(full_name)) > 0),
  contact text NOT NULL,
  email text NOT NULL,
  availability text NOT NULL DEFAULT 'Weekdays'::text CHECK (availability = ANY (ARRAY['Weekdays'::text, 'Weekends'::text, 'Every day'::text, 'Custom'::text])),
  address text NOT NULL DEFAULT ''::text,
  city text NOT NULL DEFAULT ''::text,
  province text NOT NULL DEFAULT ''::text,
  lat double precision CHECK (lat >= '-90'::integer::double precision AND lat <= 90::double precision),
  lng double precision CHECK (lng >= '-180'::integer::double precision AND lng <= 180::double precision),
  about text NOT NULL DEFAULT ''::text CHECK (char_length(about) <= 2000),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  schedule jsonb,
  CONSTRAINT providers_pkey PRIMARY KEY (user_id),
  CONSTRAINT providers_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id)
);
CREATE TABLE public.services (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  provider_id uuid NOT NULL,
  name text NOT NULL CHECK (char_length(btrim(name)) >= 2 AND char_length(btrim(name)) <= 120),
  category text NOT NULL,
  price numeric NOT NULL CHECK (price >= 0::numeric AND price <= 10000000::numeric),
  unit text NOT NULL CHECK (unit = ANY (ARRAY['per hour'::text, 'per day'::text, 'per job'::text])),
  description text NOT NULL CHECK (char_length(btrim(description)) >= 1 AND char_length(btrim(description)) <= 2000),
  skills ARRAY NOT NULL DEFAULT '{}'::text[],
  status text NOT NULL DEFAULT 'active'::text CHECK (status = ANY (ARRAY['active'::text, 'removed'::text, 'deleted'::text])),
  rating_avg numeric NOT NULL DEFAULT 0,
  rating_count integer NOT NULL DEFAULT 0,
  removed_at timestamp with time zone,
  removed_by uuid,
  removed_low_count integer,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT services_pkey PRIMARY KEY (id),
  CONSTRAINT services_provider_id_fkey FOREIGN KEY (provider_id) REFERENCES public.providers(user_id),
  CONSTRAINT services_category_fkey FOREIGN KEY (category) REFERENCES public.categories(name),
  CONSTRAINT services_removed_by_fkey FOREIGN KEY (removed_by) REFERENCES public.profiles(id)
);
CREATE TABLE public.service_requests (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  user_id uuid,
  name text NOT NULL CHECK (char_length(btrim(name)) >= 2 AND char_length(btrim(name)) <= 120),
  category text NOT NULL,
  budget integer NOT NULL DEFAULT 0 CHECK (budget >= 0),
  location text NOT NULL DEFAULT ''::text,
  description text NOT NULL DEFAULT ''::text,
  notified_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT service_requests_pkey PRIMARY KEY (id),
  CONSTRAINT service_requests_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id),
  CONSTRAINT service_requests_category_fkey FOREIGN KEY (category) REFERENCES public.categories(name)
);
CREATE TABLE public.cart_items (
  user_id uuid NOT NULL,
  service_id bigint NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT cart_items_pkey PRIMARY KEY (user_id, service_id),
  CONSTRAINT cart_items_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id),
  CONSTRAINT cart_items_service_id_fkey FOREIGN KEY (service_id) REFERENCES public.services(id)
);
CREATE TABLE public.bookings (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  ref text NOT NULL UNIQUE,
  customer_id uuid,
  customer_name text NOT NULL DEFAULT ''::text,
  service_id bigint,
  service_name text NOT NULL,
  category text NOT NULL,
  provider_id uuid,
  provider_name text NOT NULL,
  unit text NOT NULL,
  unit_price numeric NOT NULL,
  qty integer NOT NULL DEFAULT 1 CHECK (qty >= 1 AND qty <= 30),
  status text NOT NULL DEFAULT 'Ongoing'::text CHECK (status = ANY (ARRAY['Ongoing'::text, 'Completed'::text, 'Cancelled'::text])),
  location text NOT NULL,
  dest_lat double precision CHECK (dest_lat >= '-90'::integer::double precision AND dest_lat <= 90::double precision),
  dest_lng double precision CHECK (dest_lng >= '-180'::integer::double precision AND dest_lng <= 180::double precision),
  scheduled_at timestamp with time zone NOT NULL,
  when_label text NOT NULL,
  pay_method text NOT NULL CHECK (pay_method = ANY (ARRAY['gcash'::text, 'maya'::text, 'card'::text, 'cash'::text])),
  card_last4 text CHECK (card_last4 IS NULL OR card_last4 ~ '^[0-9]{4}$'::text),
  subtotal numeric NOT NULL,
  fee numeric NOT NULL,
  total numeric NOT NULL,
  pay_status text NOT NULL CHECK (pay_status = ANY (ARRAY['held'::text, 'released'::text, 'due-cash'::text, 'paid-cash'::text, 'refunded'::text, 'void'::text])),
  on_the_way_at timestamp with time zone,
  arrived_at timestamp with time zone,
  completed_at timestamp with time zone,
  cancelled_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT bookings_pkey PRIMARY KEY (id),
  CONSTRAINT bookings_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.profiles(id),
  CONSTRAINT bookings_service_id_fkey FOREIGN KEY (service_id) REFERENCES public.services(id),
  CONSTRAINT bookings_provider_id_fkey FOREIGN KEY (provider_id) REFERENCES public.providers(user_id)
);
CREATE TABLE public.booking_locations (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  booking_id uuid NOT NULL,
  lat double precision NOT NULL CHECK (lat >= '-90'::integer::double precision AND lat <= 90::double precision),
  lng double precision NOT NULL CHECK (lng >= '-180'::integer::double precision AND lng <= 180::double precision),
  speed real NOT NULL DEFAULT 0 CHECK (speed >= 0::double precision AND speed <= 250::double precision),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT booking_locations_pkey PRIMARY KEY (id),
  CONSTRAINT booking_locations_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id)
);
CREATE TABLE public.reviews (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  service_id bigint NOT NULL,
  booking_id uuid UNIQUE,
  author_id uuid,
  author_name text NOT NULL,
  stars smallint NOT NULL CHECK (stars >= 0 AND stars <= 5),
  comment text CHECK (comment IS NULL OR char_length(btrim(comment)) >= 1 AND char_length(btrim(comment)) <= 2000),
  images ARRAY NOT NULL DEFAULT '{}'::text[] CHECK (cardinality(images) <= 4),
  reply text CHECK (reply IS NULL OR char_length(btrim(reply)) >= 1 AND char_length(btrim(reply)) <= 1000),
  reply_at timestamp with time zone,
  commented_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  edited_at timestamp with time zone,
  CONSTRAINT reviews_pkey PRIMARY KEY (id),
  CONSTRAINT reviews_service_id_fkey FOREIGN KEY (service_id) REFERENCES public.services(id),
  CONSTRAINT reviews_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id),
  CONSTRAINT reviews_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.profiles(id)
);
CREATE TABLE public.reports (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  booking_id uuid NOT NULL UNIQUE,
  reporter_id uuid,
  reporter_name text NOT NULL,
  provider_id uuid,
  provider_name text NOT NULL,
  service_name text NOT NULL,
  reason text NOT NULL CHECK (reason = ANY (ARRAY['Did not show up'::text, 'Unsafe behavior'::text, 'Asked for extra or off-app payment'::text, 'Poor quality of work'::text, 'Rude or disrespectful'::text, 'Damaged or took property'::text, 'Fake or misleading profile'::text, 'Other'::text])),
  details text NOT NULL CHECK (char_length(btrim(details)) >= 20 AND char_length(btrim(details)) <= 500),
  evidence ARRAY NOT NULL CHECK (cardinality(evidence) >= 1 AND cardinality(evidence) <= 4),
  status text NOT NULL DEFAULT 'open'::text CHECK (status = ANY (ARRAY['open'::text, 'resolved'::text])),
  resolved_at timestamp with time zone,
  resolved_by uuid,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT reports_pkey PRIMARY KEY (id),
  CONSTRAINT reports_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id),
  CONSTRAINT reports_reporter_id_fkey FOREIGN KEY (reporter_id) REFERENCES public.profiles(id),
  CONSTRAINT reports_provider_id_fkey FOREIGN KEY (provider_id) REFERENCES public.providers(user_id),
  CONSTRAINT reports_resolved_by_fkey FOREIGN KEY (resolved_by) REFERENCES public.profiles(id)
);
CREATE TABLE public.notifications (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  user_id uuid NOT NULL,
  title text NOT NULL,
  message text NOT NULL,
  icon text NOT NULL DEFAULT 'bell'::text,
  unread boolean NOT NULL DEFAULT true,
  ref text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT notifications_pkey PRIMARY KEY (id),
  CONSTRAINT notifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id)
);
CREATE TABLE public.conversations (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_a uuid NOT NULL,
  user_b uuid NOT NULL,
  last_message_at timestamp with time zone NOT NULL DEFAULT now(),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT conversations_pkey PRIMARY KEY (id),
  CONSTRAINT conversations_user_a_fkey FOREIGN KEY (user_a) REFERENCES public.profiles(id),
  CONSTRAINT conversations_user_b_fkey FOREIGN KEY (user_b) REFERENCES public.profiles(id)
);
CREATE TABLE public.messages (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  conversation_id uuid NOT NULL,
  sender_id uuid NOT NULL,
  body text NOT NULL,
  read_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  images ARRAY NOT NULL DEFAULT '{}'::text[],
  CONSTRAINT messages_pkey PRIMARY KEY (id),
  CONSTRAINT messages_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES public.conversations(id),
  CONSTRAINT messages_sender_id_fkey FOREIGN KEY (sender_id) REFERENCES public.profiles(id)
);
CREATE TABLE public.provider_warnings (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  provider_id uuid NOT NULL,
  reason text NOT NULL,
  message text NOT NULL DEFAULT ''::text CHECK (char_length(message) <= 300),
  admin_id uuid,
  admin_email text NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT provider_warnings_pkey PRIMARY KEY (id),
  CONSTRAINT provider_warnings_provider_id_fkey FOREIGN KEY (provider_id) REFERENCES public.providers(user_id),
  CONSTRAINT provider_warnings_admin_id_fkey FOREIGN KEY (admin_id) REFERENCES public.profiles(id)
);
CREATE TABLE public.admin_log (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  admin_id uuid,
  admin_email text NOT NULL DEFAULT ''::text,
  message text NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT admin_log_pkey PRIMARY KEY (id),
  CONSTRAINT admin_log_admin_id_fkey FOREIGN KEY (admin_id) REFERENCES public.profiles(id)
);
CREATE TABLE public.review_reports (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  review_id bigint NOT NULL,
  reporter_id uuid,
  reporter_name text NOT NULL,
  author_name text NOT NULL,
  service_name text NOT NULL,
  review_text text NOT NULL,
  reason text NOT NULL CHECK (reason = ANY (ARRAY['Abusive or offensive language'::text, 'Harassment or threats'::text, 'Hate speech or discrimination'::text, 'Spam or fake review'::text, 'Shares personal information'::text, 'Not about this service'::text, 'Other'::text])),
  details text CHECK (details IS NULL OR char_length(btrim(details)) >= 1 AND char_length(btrim(details)) <= 300),
  status text NOT NULL DEFAULT 'open'::text CHECK (status = ANY (ARRAY['open'::text, 'resolved'::text])),
  outcome text CHECK (outcome = ANY (ARRAY['removed'::text, 'dismissed'::text])),
  resolved_at timestamp with time zone,
  resolved_by uuid,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT review_reports_pkey PRIMARY KEY (id),
  CONSTRAINT review_reports_review_id_fkey FOREIGN KEY (review_id) REFERENCES public.reviews(id),
  CONSTRAINT review_reports_reporter_id_fkey FOREIGN KEY (reporter_id) REFERENCES public.profiles(id),
  CONSTRAINT review_reports_resolved_by_fkey FOREIGN KEY (resolved_by) REFERENCES public.profiles(id)
);
CREATE TABLE public.client_reports (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  booking_id uuid NOT NULL UNIQUE,
  reporter_id uuid,
  reporter_name text NOT NULL,
  client_id uuid,
  client_name text NOT NULL,
  service_name text NOT NULL,
  reason text NOT NULL CHECK (reason = ANY (ARRAY['Rude or abusive language'::text, 'Harassment or inappropriate advances'::text, 'Threats or unsafe behavior'::text, 'Unreachable or did not show up'::text, 'Refused to pay or asked for free work'::text, 'Asked for off-app payment'::text, 'Damaged or misused property'::text, 'Fake booking or prank'::text, 'Other'::text])),
  details text NOT NULL CHECK (char_length(btrim(details)) >= 20 AND char_length(btrim(details)) <= 500),
  evidence ARRAY NOT NULL DEFAULT '{}'::text[] CHECK (cardinality(evidence) <= 4),
  status text NOT NULL DEFAULT 'open'::text CHECK (status = ANY (ARRAY['open'::text, 'resolved'::text])),
  resolved_at timestamp with time zone,
  resolved_by uuid,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT client_reports_pkey PRIMARY KEY (id),
  CONSTRAINT client_reports_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id),
  CONSTRAINT client_reports_reporter_id_fkey FOREIGN KEY (reporter_id) REFERENCES public.profiles(id),
  CONSTRAINT client_reports_client_id_fkey FOREIGN KEY (client_id) REFERENCES public.profiles(id),
  CONSTRAINT client_reports_resolved_by_fkey FOREIGN KEY (resolved_by) REFERENCES public.profiles(id)
);
CREATE TABLE public.provider_payment_methods (
  provider_id uuid NOT NULL,
  method text NOT NULL CHECK (method = ANY (ARRAY['gcash'::text, 'maya'::text, 'card'::text])),
  account_name text NOT NULL CHECK (char_length(btrim(account_name)) >= 2 AND char_length(btrim(account_name)) <= 100),
  account_number text NOT NULL CHECK (char_length(account_number) >= 11 AND char_length(account_number) <= 19 AND account_number ~ '^[0-9]+$'::text),
  bank_name text CHECK (bank_name IS NULL OR char_length(btrim(bank_name)) >= 2 AND char_length(btrim(bank_name)) <= 60),
  expiry text CHECK (expiry IS NULL OR expiry ~ '^(0[1-9]|1[0-2])/[0-9]{2}$'::text),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT provider_payment_methods_pkey PRIMARY KEY (provider_id, method),
  CONSTRAINT provider_payment_methods_provider_id_fkey FOREIGN KEY (provider_id) REFERENCES public.providers(user_id)
);
CREATE TABLE public.booking_customer_locations (
  booking_id uuid NOT NULL,
  lat double precision NOT NULL CHECK (lat >= '-90'::integer::double precision AND lat <= 90::double precision),
  lng double precision NOT NULL CHECK (lng >= '-180'::integer::double precision AND lng <= 180::double precision),
  accuracy real,
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT booking_customer_locations_pkey PRIMARY KEY (booking_id),
  CONSTRAINT booking_customer_locations_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id)
);
CREATE TABLE public.booking_requests (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL,
  customer_name text NOT NULL DEFAULT ''::text,
  provider_id uuid NOT NULL,
  provider_name text NOT NULL DEFAULT ''::text,
  service_id bigint NOT NULL,
  service_name text NOT NULL,
  unit text NOT NULL,
  unit_price numeric NOT NULL,
  qty integer NOT NULL CHECK (qty >= 1 AND qty <= 30),
  location text NOT NULL,
  requested_date date NOT NULL,
  requested_time text NOT NULL CHECK (requested_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'::text),
  when_label text NOT NULL,
  pay_method text NOT NULL CHECK (pay_method = ANY (ARRAY['gcash'::text, 'maya'::text, 'card'::text, 'cash'::text])),
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending'::text CHECK (status = ANY (ARRAY['pending'::text, 'approved'::text, 'declined'::text, 'cancelled'::text, 'expired'::text])),
  decline_reason text,
  booking_id uuid,
  decided_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  outside_schedule boolean NOT NULL DEFAULT false,
  CONSTRAINT booking_requests_pkey PRIMARY KEY (id),
  CONSTRAINT booking_requests_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.profiles(id),
  CONSTRAINT booking_requests_provider_id_fkey FOREIGN KEY (provider_id) REFERENCES public.providers(user_id),
  CONSTRAINT booking_requests_service_id_fkey FOREIGN KEY (service_id) REFERENCES public.services(id),
  CONSTRAINT booking_requests_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id)
);
CREATE TABLE public.feedback (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  user_id uuid,
  email text,
  topic text NOT NULL DEFAULT 'Other'::text,
  rating smallint CHECK (rating >= 1 AND rating <= 5),
  message text NOT NULL CHECK (char_length(message) >= 10 AND char_length(message) <= 1500),
  page text,
  status text NOT NULL DEFAULT 'new'::text CHECK (status = ANY (ARRAY['new'::text, 'reviewed'::text, 'done'::text])),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  reviewed_at timestamp with time zone,
  reviewed_by uuid,
  CONSTRAINT feedback_pkey PRIMARY KEY (id),
  CONSTRAINT feedback_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id),
  CONSTRAINT feedback_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES auth.users(id)
);
CREATE TABLE public.provider_points (
  provider_id uuid NOT NULL,
  lat double precision CHECK (lat IS NULL OR lat >= '-90'::integer::double precision AND lat <= 90::double precision),
  lng double precision CHECK (lng IS NULL OR lng >= '-180'::integer::double precision AND lng <= 180::double precision),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT provider_points_pkey PRIMARY KEY (provider_id),
  CONSTRAINT provider_points_provider_id_fkey FOREIGN KEY (provider_id) REFERENCES auth.users(id)
);