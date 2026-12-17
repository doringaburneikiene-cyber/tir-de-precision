-- Tir de précision – debesies duomenų bazė (Supabase / Postgres)
-- Principas: kiekvienas mato tik save; kitiems prieigą suteikia pats.
--   * treneris (coach) – mato žaidėjo treniruotes ir statistiką (tik skaityti)
--   * draugas (friend) – mato tik suvestinę (vidurkis, rekordas, progresas)
--   * lentelė – suvestinė matoma visiems, tik jei žaidėjas pats įjungė
-- Debesis veikia tik su galiojančiu Pro (lentelė entitlements, pildo serveris).
-- Paleiskite visą failą Supabase → SQL Editor.

create extension if not exists pgcrypto;

-- ---------- Profiliai ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 60),
  gender text check (gender in ('m','f')),
  avatar jsonb,
  club text check (char_length(club) <= 80),
  country text check (char_length(country) <= 2),
  on_board boolean not null default false,          -- dalyvauja klubo / šalies lentelėje
  friend_code text unique default upper(substr(encode(gen_random_bytes(6),'hex'),1,8)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- Pro teisė (pildo tik serveris su service role raktu) ----------
create table if not exists public.entitlements (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan text not null,
  until date,                                        -- null = neribotai
  license_key text,
  updated_at timestamptz not null default now()
);
create or replace function public.has_pro(uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from entitlements e where e.user_id = uid and (e.until is null or e.until >= current_date));
$$;

-- ---------- Prieigos (treneris / draugas) ----------
create table if not exists public.grants (
  owner uuid not null references auth.users(id) on delete cascade,   -- kieno duomenys
  viewer uuid not null references auth.users(id) on delete cascade,  -- kas mato
  role text not null check (role in ('coach','friend')),
  status text not null default 'pending' check (status in ('pending','accepted')),
  created_at timestamptz not null default now(),
  primary key (owner, viewer, role),
  check (owner <> viewer)
);
create or replace function public.can_coach(target uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from grants g where g.owner = target and g.viewer = auth.uid() and g.role = 'coach' and g.status = 'accepted');
$$;
create or replace function public.is_friend(target uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from grants g where g.role = 'friend' and g.status = 'accepted'
                and ((g.owner = target and g.viewer = auth.uid()) or (g.viewer = target and g.owner = auth.uid())));
$$;

-- ---------- Žaidėjai ----------
-- owner = kas sukūrė (pvz. Almanto telefone); linked_user = kas tas žaidėjas yra (Doringa, kai „pasiima“ save)
create table if not exists public.players (
  id text primary key,
  owner uuid not null references auth.users(id) on delete cascade,
  linked_user uuid references auth.users(id) on delete set null,
  name text not null check (char_length(name) <= 60),
  gender text check (gender in ('m','f')),
  avatar jsonb,
  extra jsonb,                                       -- užrašų planas, pastabos ir kt.
  deleted boolean not null default false,
  updated_at timestamptz not null default now()
);
create index if not exists players_owner on public.players(owner);
create index if not exists players_linked on public.players(linked_user);

create or replace function public.player_access(pid text, write boolean default false) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from players p where p.id = pid and (
      p.owner = auth.uid() or p.linked_user = auth.uid()
      or (not write and p.linked_user is not null and can_coach(p.linked_user))));
$$;

-- ---------- Treniruotės ----------
create table if not exists public.sessions (
  id text primary key,
  player_id text not null references public.players(id) on delete cascade,
  recorded_by uuid not null references auth.users(id) on delete cascade,
  date date not null,
  kind text,
  mode text,
  data jsonb not null,                               -- visa sesija kaip programėlėje (metimai, refleksija…)
  deleted boolean not null default false,
  updated_at timestamptz not null default now()
);
create index if not exists sessions_player on public.sessions(player_id, updated_at);
create index if not exists sessions_rec on public.sessions(recorded_by, updated_at);

-- ---------- Pasiėmimo nuorodos (Almantas → Doringa: „tai tu“) ----------
create table if not exists public.claims (
  token text primary key default encode(gen_random_bytes(16),'hex'),
  player_id text not null references public.players(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null default now() + interval '14 days',
  used_by uuid references auth.users(id)
);
-- Panaudoti nuorodą: žaidėjas susiejamas su prisijungusiu žmogumi
create or replace function public.claim_player(p_token text) returns text
language plpgsql security definer set search_path = public as $$
declare c claims; begin
  select * into c from claims where token = p_token for update;
  if c is null or c.used_by is not null or c.expires_at < now() then raise exception 'claim_invalid'; end if;
  update players set linked_user = auth.uid(), updated_at = now() where id = c.player_id and linked_user is null;
  if not found then raise exception 'claim_taken'; end if;
  update claims set used_by = auth.uid() where token = p_token;
  return c.player_id;
end $$;

-- ---------- Suvestinė draugams ir lentelei (skaičiuoja programėlė) ----------
create table if not exists public.summaries (
  user_id uuid primary key references auth.users(id) on delete cascade,
  avg30 numeric(5,1),            -- pilnų serijų vidurkis per 30 d. (/100)
  avg90 numeric(5,1),
  best int,                      -- geriausia serija
  series_30 int,
  trend numeric(5,1),            -- pokytis per 30 d.
  updated_at timestamptz not null default now()
);

-- ---------- Prieigos taisyklės (RLS) ----------
alter table public.profiles enable row level security;
alter table public.entitlements enable row level security;
alter table public.grants enable row level security;
alter table public.players enable row level security;
alter table public.sessions enable row level security;
alter table public.claims enable row level security;
alter table public.summaries enable row level security;

-- profiliai: savo – viską; kitų – vardą/avatarą mato draugai, treneriai, lentelės dalyviai ir tie, su kuriais yra prieiga
drop policy if exists prof_self on public.profiles;
create policy prof_self on public.profiles for all using (id = auth.uid()) with check (id = auth.uid());
drop policy if exists prof_others on public.profiles;
create policy prof_others on public.profiles for select using (
  on_board or is_friend(id) or can_coach(id)
  or exists(select 1 from grants g where (g.owner = id and g.viewer = auth.uid()) or (g.viewer = id and g.owner = auth.uid())));

drop policy if exists ent_self on public.entitlements;
create policy ent_self on public.entitlements for select using (user_id = auth.uid());

-- prieigos: matyti savo; prašyti gali tik žiūrintysis (viewer), patvirtinti – savininkas (owner); atšaukti – abu
drop policy if exists gr_sel on public.grants;
create policy gr_sel on public.grants for select using (owner = auth.uid() or viewer = auth.uid());
drop policy if exists gr_ins on public.grants;
create policy gr_ins on public.grants for insert with check (
  (viewer = auth.uid() and status = 'pending') or (owner = auth.uid()));
drop policy if exists gr_upd on public.grants;
create policy gr_upd on public.grants for update using (owner = auth.uid()) with check (owner = auth.uid());
drop policy if exists gr_del on public.grants;
create policy gr_del on public.grants for delete using (owner = auth.uid() or viewer = auth.uid());

-- žaidėjai
drop policy if exists pl_sel on public.players;
create policy pl_sel on public.players for select using (owner = auth.uid() or linked_user = auth.uid() or player_access(id));
drop policy if exists pl_ins on public.players;
create policy pl_ins on public.players for insert with check (owner = auth.uid() and has_pro(auth.uid()));
drop policy if exists pl_upd on public.players;
create policy pl_upd on public.players for update using (owner = auth.uid() or linked_user = auth.uid())
  with check (owner = auth.uid() or linked_user = auth.uid());

-- treniruotės: rašyti gali tas, kuris užrašė, ir žaidėjo savininkas/susietas žmogus (su Pro)
drop policy if exists se_sel on public.sessions;
create policy se_sel on public.sessions for select using (recorded_by = auth.uid() or player_access(player_id));
drop policy if exists se_ins on public.sessions;
create policy se_ins on public.sessions for insert with check (
  recorded_by = auth.uid() and has_pro(auth.uid()) and player_access(player_id, true));
drop policy if exists se_upd on public.sessions;
create policy se_upd on public.sessions for update using (recorded_by = auth.uid() or player_access(player_id, true))
  with check (has_pro(auth.uid()));

-- pasiėmimo nuorodos: kurti gali žaidėjo savininkas; skaityti – tik kūrėjas (panaudojama per claim_player)
drop policy if exists cl_ins on public.claims;
create policy cl_ins on public.claims for insert with check (created_by = auth.uid() and exists(select 1 from players p where p.id = player_id and p.owner = auth.uid()));
drop policy if exists cl_sel on public.claims;
create policy cl_sel on public.claims for select using (created_by = auth.uid());

-- suvestinės
drop policy if exists su_self on public.summaries;
create policy su_self on public.summaries for all using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists su_read on public.summaries;
create policy su_read on public.summaries for select using (
  is_friend(user_id) or can_coach(user_id)
  or exists(select 1 from profiles p where p.id = user_id and p.on_board));

-- Draugo pridėjimas pagal kodą: sukuria prašymą, kurį kitas patvirtina
create or replace function public.request_friend(p_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare target uuid; begin
  select id into target from profiles where friend_code = upper(p_code);
  if target is null then raise exception 'code_not_found'; end if;
  if target = auth.uid() then raise exception 'self'; end if;
  if (select count(*) from grants where role = 'friend' and viewer = auth.uid() and status = 'pending') >= 20 then raise exception 'too_many_pending'; end if;
  insert into grants(owner, viewer, role, status) values (target, auth.uid(), 'friend', 'pending')
    on conflict do nothing;
  return target;
end $$;

-- Naujas profilis po registracijos
create or replace function public.on_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin insert into profiles(id, display_name) values (new.id, coalesce(new.raw_user_meta_data->>'name', '')) on conflict do nothing; return new; end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.on_new_user();

-- Prieigos teisės (reikia, kai Supabase „Grant API access to new tables automatically“ išjungta).
-- Neprisijungę (anon) negauna nieko; prisijungusiems leidžiama tik tai, ką dar papildomai riboja RLS taisyklės.
revoke all on public.profiles, public.entitlements, public.grants, public.players, public.sessions, public.claims, public.summaries from anon;
grant select, insert, update, delete on public.profiles  to authenticated;
grant select                         on public.entitlements to authenticated;
grant select, insert, update, delete on public.grants    to authenticated;
grant select, insert, update         on public.players   to authenticated;
grant select, insert, update         on public.sessions  to authenticated;
grant select, insert                 on public.claims    to authenticated;
grant select, insert, update, delete on public.summaries to authenticated;
grant all on public.profiles, public.entitlements, public.grants, public.players, public.sessions, public.claims, public.summaries to service_role;
revoke execute on function public.has_pro(uuid), public.can_coach(uuid), public.is_friend(uuid), public.player_access(text, boolean),
  public.claim_player(text), public.request_friend(text), public.on_new_user() from public, anon;
grant execute on function public.has_pro(uuid), public.can_coach(uuid), public.is_friend(uuid), public.player_access(text, boolean),
  public.claim_player(text), public.request_friend(text) to authenticated, service_role;

-- Laiko žymė nustatoma serveryje (ne telefono laikrodžiu) – pagal ją programėlė parsisiunčia tik pasikeitusius įrašus
create or replace function public.touch_updated() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists players_touch on public.players;
create trigger players_touch before insert or update on public.players for each row execute function public.touch_updated();
drop trigger if exists sessions_touch on public.sessions;
create trigger sessions_touch before insert or update on public.sessions for each row execute function public.touch_updated();
drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch before update on public.profiles for each row execute function public.touch_updated();
drop trigger if exists summaries_touch on public.summaries;
create trigger summaries_touch before insert or update on public.summaries for each row execute function public.touch_updated();
create index if not exists players_upd on public.players(owner, updated_at);

-- El. paštas profilyje: lentelėje „profiles“ matosi, kuris el. paštas yra kuris žaidėjas (pildo programėlė)
alter table public.profiles add column if not exists email text check (char_length(email) <= 200);

-- ---------- Susiejimas: kitas žaidėjas (Almantas) žymi mano (Doringos) rezultatus savo telefone ----------
-- Almantas randa Doringą pagal tikslų el. paštą ir siunčia prašymą; susiejama tik Doringai patvirtinus.
alter table public.players add column if not exists link_pending uuid references auth.users(id) on delete set null;

create or replace function public.find_user(p_email text) returns table(id uuid, display_name text, gender text, avatar jsonb)
language sql stable security definer set search_path = public, auth as $$
  select u.id, coalesce(p.display_name, ''), p.gender, p.avatar
  from auth.users u left join public.profiles p on p.id = u.id
  where auth.uid() is not null and lower(u.email) = lower(trim(p_email)) and u.id <> auth.uid()
  limit 1;
$$;

create or replace function public.request_link(p_player text, p_target uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_target = auth.uid() then raise exception 'self'; end if;
  if not exists(select 1 from players where id = p_player and owner = auth.uid()) then raise exception 'not_owner'; end if;
  update players set link_pending = p_target where id = p_player and linked_user is distinct from p_target;
end $$;

create or replace function public.my_links() returns table(player_id text, player_name text, owner_name text, owner_email text, status text, sessions int)
language sql stable security definer set search_path = public, auth as $$
  select pl.id, pl.name, coalesce(pr.display_name, ''), u.email::text,
         case when pl.linked_user = auth.uid() then 'accepted' else 'pending' end,
         (select count(*)::int from sessions s where s.player_id = pl.id and not s.deleted)
  from players pl join auth.users u on u.id = pl.owner left join profiles pr on pr.id = pl.owner
  where (pl.link_pending = auth.uid() or pl.linked_user = auth.uid()) and not pl.deleted;
$$;

create or replace function public.answer_link(p_player text, p_accept boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_accept then update players set linked_user = auth.uid(), link_pending = null where id = p_player and link_pending = auth.uid();
  else update players set link_pending = null where id = p_player and link_pending = auth.uid(); end if;
end $$;

create or replace function public.unlink_me(p_player text) returns void
language sql security definer set search_path = public as $$
  update players set linked_user = null where id = p_player and linked_user = auth.uid();
$$;

revoke execute on function public.find_user(text), public.request_link(text, uuid), public.my_links(), public.answer_link(text, boolean), public.unlink_me(text) from public, anon;
grant execute on function public.find_user(text), public.request_link(text, uuid), public.my_links(), public.answer_link(text, boolean), public.unlink_me(text) to authenticated;

-- ---------- Draugai: kas ką mato ----------
-- Suvestinėje programėlė įrašo tik tai, ką žmogus leido rodyti draugams (kas neleista – null).
alter table public.summaries add column if not exists share jsonb;
alter table public.summaries add column if not exists prog jsonb;          -- [{m:"2026-07", v:54.2}, …] pilnų serijų vidurkis per mėnesį
alter table public.summaries add column if not exists sessions30 int;      -- treniruočių dienų per 30 d.
alter table public.summaries add column if not exists comp_best int;
alter table public.summaries add column if not exists best_date date;

create or replace function public.request_friend_uid(p_target uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_target is null or p_target = auth.uid() then raise exception 'self'; end if;
  if exists(select 1 from grants where role = 'friend' and owner = auth.uid() and viewer = p_target) then
    update grants set status = 'accepted' where role = 'friend' and owner = auth.uid() and viewer = p_target;   -- abu paprašė – iškart draugai
  else
    if (select count(*) from grants where role = 'friend' and viewer = auth.uid() and status = 'pending') >= 20 then raise exception 'too_many_pending'; end if;
    insert into grants(owner, viewer, role, status) values (p_target, auth.uid(), 'friend', 'pending') on conflict do nothing;
  end if;
end $$;

create or replace function public.my_friends() returns table(uid uuid, display_name text, avatar jsonb, gender text, status text, incoming boolean)
language sql stable security definer set search_path = public as $$
  select case when g.owner = auth.uid() then g.viewer else g.owner end,
         coalesce(p.display_name, ''), p.avatar, p.gender, g.status, (g.owner = auth.uid() and g.status = 'pending')
  from grants g join profiles p on p.id = (case when g.owner = auth.uid() then g.viewer else g.owner end)
  where g.role = 'friend' and (g.owner = auth.uid() or g.viewer = auth.uid());
$$;

create or replace function public.answer_friend(p_uid uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_accept then update grants set status = 'accepted' where role = 'friend' and owner = auth.uid() and viewer = p_uid;
  else delete from grants where role = 'friend' and owner = auth.uid() and viewer = p_uid; end if;
end $$;

create or replace function public.remove_friend(p_uid uuid) returns void
language sql security definer set search_path = public as $$
  delete from grants where role = 'friend' and ((owner = auth.uid() and viewer = p_uid) or (owner = p_uid and viewer = auth.uid()));
$$;

revoke execute on function public.request_friend_uid(uuid), public.my_friends(), public.answer_friend(uuid, boolean), public.remove_friend(uuid) from public, anon;
grant execute on function public.request_friend_uid(uuid), public.my_friends(), public.answer_friend(uuid, boolean), public.remove_friend(uuid) to authenticated;


-- ---------- Įrenginiai: viena paskyra – ne daugiau kaip N įrenginių (numatyta 2) ----------
-- Programėlė kiekvienoje užklausoje siunčia antraštę x-device. Žaidėjus, treniruotes ir suvestines
-- skaityti ir rašyti galima tik iš užregistruoto (neatjungto) įrenginio.
alter table public.entitlements add column if not exists devices int;   -- įrenginių riba (nustatoma administravimo puslapyje)

create table if not exists public.devices (
  user_id    uuid not null references auth.users(id) on delete cascade,
  device_id  text not null,
  name       text,
  created_at timestamptz not null default now(),
  last_seen  timestamptz not null default now(),
  revoked    boolean not null default false,
  primary key (user_id, device_id)
);
alter table public.devices enable row level security;
drop policy if exists dev_sel on public.devices;
create policy dev_sel on public.devices for select using (user_id = auth.uid());
grant select on public.devices to authenticated;

create or replace function public.req_device() returns text
language sql stable as $$
  select coalesce(nullif(current_setting('request.headers', true), '')::json->>'x-device', '');
$$;

create or replace function public.dev_ok() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from devices where user_id = auth.uid() and device_id = req_device() and not revoked);
$$;

create or replace function public.register_device(p_name text, p_fresh boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d text := req_device(); lim int; n int; r devices%rowtype;
begin
  if auth.uid() is null then raise exception 'auth'; end if;
  if length(d) < 16 then raise exception 'device'; end if;
  -- bent 3 įrenginiai (pvz., du telefonai ir kompiuteris); administratorius gali leisti daugiau
  select greatest(coalesce((select e.devices from entitlements e where e.user_id = auth.uid()), 3), 3) into lim;
  delete from devices where user_id = auth.uid() and revoked and last_seen < now() - interval '60 days';
  select * into r from devices where user_id = auth.uid() and device_id = d;
  if found and r.revoked and p_fresh then delete from devices where user_id = auth.uid() and device_id = d; found := false;
  elsif found and r.revoked then return jsonb_build_object('ok', false, 'revoked', true);
  elsif found then
    update devices set last_seen = now(), name = coalesce(nullif(left(p_name, 60), ''), name) where user_id = auth.uid() and device_id = d;
    return jsonb_build_object('ok', true, 'limit', lim);
  end if;
  select count(*) into n from devices where user_id = auth.uid() and not revoked;
  if n >= lim then
    return jsonb_build_object('ok', false, 'full', true, 'limit', lim, 'devices',
      (select coalesce(jsonb_agg(jsonb_build_object('id', x.device_id, 'name', x.name, 'last_seen', x.last_seen) order by x.last_seen desc), '[]'::jsonb)
       from devices x where x.user_id = auth.uid() and not x.revoked));
  end if;
  insert into devices(user_id, device_id, name) values (auth.uid(), d, left(p_name, 60));
  return jsonb_build_object('ok', true, 'limit', lim);
end $$;

-- kito įrenginio atjungimas (jis sužinos, kai kitą kartą jungsis); savo – atsijungiant (vieta atlaisvinama)
create or replace function public.remove_device(p_id text) returns void
language sql security definer set search_path = public as $$
  delete from devices where user_id = auth.uid() and device_id = p_id and device_id = req_device();
  update devices set revoked = true, last_seen = now() where user_id = auth.uid() and device_id = p_id and device_id <> req_device();
$$;

revoke execute on function public.register_device(text, boolean), public.remove_device(text), public.dev_ok() from public, anon;
grant execute on function public.register_device(text, boolean), public.remove_device(text), public.dev_ok() to authenticated;

-- papildomos (ribojančios) taisyklės: be užregistruoto įrenginio duomenų nei matyti, nei keisti negalima
drop policy if exists pl_dev on public.players;
create policy pl_dev on public.players as restrictive for all to authenticated using ((select dev_ok())) with check ((select dev_ok()));
drop policy if exists se_dev on public.sessions;
create policy se_dev on public.sessions as restrictive for all to authenticated using ((select dev_ok())) with check ((select dev_ok()));
drop policy if exists su_dev on public.summaries;
create policy su_dev on public.summaries as restrictive for all to authenticated using ((select dev_ok())) with check ((select dev_ok()));

-- ---------- Draugai: ką mato kiekvienas draugas (atskirai) ----------
-- friend_share: ką savininkas (owner) leidžia matyti konkrečiam draugui (viewer). Jei eilutės nėra – galioja bendras summaries.share.
create table if not exists public.friend_share (
  owner  uuid not null references auth.users(id) on delete cascade,
  viewer uuid not null references auth.users(id) on delete cascade,
  share  jsonb not null,
  primary key (owner, viewer)
);
alter table public.friend_share enable row level security;
drop policy if exists fs_self on public.friend_share;
create policy fs_self on public.friend_share for all using (owner = auth.uid()) with check (owner = auth.uid());
grant select, insert, update, delete on public.friend_share to authenticated;

-- draugai suvestinių tiesiogiai nebeskaito – tik per friend_summaries(), kuri paslepia tai, ko draugas nenori rodyti
drop policy if exists su_read on public.summaries;
create policy su_read on public.summaries for select using (can_coach(user_id));

alter table public.summaries add column if not exists league jsonb;
alter table public.summaries add column if not exists sessions_all int;   -- treniruočių dienų iš viso
alter table public.summaries add column if not exists best_grid jsonb;    -- rekordinės serijos 20 metimų (rungtis, atstumas, taškai, rezultatas)
alter table public.summaries add column if not exists stats90 jsonb;      -- 90 d. rodikliai: vidurkis /100, pataikymas, karo, geriausia, serijos, metimai, dienos   -- {w:{k,days,n,avg,best}, m:{…}, y:{…}} – draugų lygai
drop function if exists public.friend_summaries();
create or replace function public.friend_summaries()
returns table(user_id uuid, avg30 numeric, avg90 numeric, best int, best_date date, comp_best int,
              series_30 int, sessions30 int, trend numeric, prog jsonb, league jsonb, sessions_all int, best_grid jsonb, stats90 jsonb)
language sql stable security definer set search_path = public as $$
  select s.user_id,
    case when coalesce((x.sh->>'avg')::boolean, true)   then s.avg30 end,
    case when coalesce((x.sh->>'avg')::boolean, true)   then s.avg90 end,
    case when coalesce((x.sh->>'best')::boolean, true)  then s.best end,
    case when coalesce((x.sh->>'best')::boolean, true)  then s.best_date end,
    case when coalesce((x.sh->>'best')::boolean, true)  then s.comp_best end,
    case when coalesce((x.sh->>'count')::boolean, true) then s.series_30 end,
    case when coalesce((x.sh->>'count')::boolean, true) then s.sessions30 end,
    case when coalesce((x.sh->>'prog')::boolean, true)  then s.trend end,
    case when coalesce((x.sh->>'prog')::boolean, true)  then s.prog end,
    (select jsonb_object_agg(k, v
        - (case when coalesce((x.sh->>'avg')::boolean, true)   then '' else 'avg'  end)
        - (case when coalesce((x.sh->>'best')::boolean, true)  then '' else 'best' end)
        - (case when coalesce((x.sh->>'count')::boolean, true) then '' else 'days' end)
        - (case when coalesce((x.sh->>'count')::boolean, true) then '' else 'n'    end))
     from jsonb_each(coalesce(s.league, '{}'::jsonb)) as e(k, v)),
    case when coalesce((x.sh->>'count')::boolean, true) then s.sessions_all end,
    case when coalesce((x.sh->>'best')::boolean, true)  then s.best_grid end,
    case when coalesce((x.sh->>'avg')::boolean, true)   then s.stats90 end
  from summaries s
  join grants g on g.role = 'friend' and g.status = 'accepted'
    and ((g.owner = auth.uid() and g.viewer = s.user_id) or (g.viewer = auth.uid() and g.owner = s.user_id))
  left join friend_share f on f.owner = s.user_id and f.viewer = auth.uid()
  cross join lateral (select coalesce(f.share, s.share, '{}'::jsonb) as sh) x
  where s.user_id <> auth.uid() and dev_ok();
$$;
revoke execute on function public.friend_summaries() from public, anon;
grant execute on function public.friend_summaries() to authenticated;

-- ---------- Pasidalintos serijos (visa lentelė draugams) ----------
create table if not exists public.shared_series (
  id          uuid primary key default gen_random_uuid(),
  owner       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at  timestamptz not null default now(),
  recipients  uuid[],                -- null – visiems draugams
  sum         int,
  note        text check (char_length(note) <= 200),
  data        jsonb not null         -- vardas, data, serijos metimai
);
create index if not exists shared_series_owner on public.shared_series(owner, created_at desc);
alter table public.shared_series enable row level security;
drop policy if exists ss_own on public.shared_series;
create policy ss_own on public.shared_series for all using (owner = auth.uid()) with check (owner = auth.uid() and has_pro(auth.uid()));
drop policy if exists ss_read on public.shared_series;
create policy ss_read on public.shared_series for select using (
  owner <> auth.uid() and is_friend(owner) and (recipients is null or auth.uid() = any(recipients)));
drop policy if exists ss_dev on public.shared_series;
create policy ss_dev on public.shared_series as restrictive for all to authenticated using ((select dev_ok())) with check ((select dev_ok()));
grant select, insert, delete on public.shared_series to authenticated;

-- ---------- Draugų reakcijos į pasidalintas serijas (👏 🔥 💪 😮) ----------
create table if not exists public.series_reactions (
  series_id  uuid not null references public.shared_series(id) on delete cascade,
  from_uid   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  emoji      text not null check (emoji in ('clap','fire','strong','wow')),
  created_at timestamptz not null default now(),
  primary key (series_id, from_uid)
);
alter table public.series_reactions enable row level security;
drop policy if exists sr_write on public.series_reactions;
create policy sr_write on public.series_reactions for all
  using (from_uid = auth.uid())
  with check (from_uid = auth.uid() and exists(select 1 from shared_series s where s.id = series_id));   -- matomą seriją (pagal ss_read)
drop policy if exists sr_owner on public.series_reactions;
create policy sr_owner on public.series_reactions for select
  using (exists(select 1 from shared_series s where s.id = series_id and s.owner = auth.uid()));
drop policy if exists sr_dev on public.series_reactions;
create policy sr_dev on public.series_reactions as restrictive for all to authenticated using ((select dev_ok())) with check ((select dev_ok()));
grant select, insert, update, delete on public.series_reactions to authenticated;

-- Sveikinimai už pagerintą rekordą (draugas mato rekordą, nes jam leista – friend_summaries)
create table if not exists public.record_reactions (
  owner      uuid not null references auth.users(id) on delete cascade,   -- kieno rekordas
  best       int  not null check (best between 0 and 100),
  from_uid   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  emoji      text not null check (emoji in ('clap','fire','strong','wow')),
  created_at timestamptz not null default now(),
  primary key (owner, best, from_uid)
);
alter table public.record_reactions enable row level security;
drop policy if exists rr_write on public.record_reactions;
create policy rr_write on public.record_reactions for all
  using (from_uid = auth.uid())
  with check (from_uid = auth.uid() and owner <> auth.uid() and is_friend(owner));
drop policy if exists rr_owner on public.record_reactions;
create policy rr_owner on public.record_reactions for select using (owner = auth.uid());
drop policy if exists rr_dev on public.record_reactions;
create policy rr_dev on public.record_reactions as restrictive for all to authenticated using ((select dev_ok())) with check ((select dev_ok()));
grant select, insert, update, delete on public.record_reactions to authenticated;

-- kas sureagavo į mano serijas ir rekordus (vardas ir avataras – iš profilio); kind: 'series' | 'record'
drop function if exists public.my_reactions();
create or replace function public.my_reactions() returns table(kind text, series_id uuid, sum int, from_uid uuid, display_name text, avatar jsonb, emoji text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select * from (
    select 'series'::text, r.series_id, s.sum, r.from_uid, p.display_name, p.avatar, r.emoji, r.created_at
    from series_reactions r join shared_series s on s.id = r.series_id and s.owner = auth.uid()
    left join profiles p on p.id = r.from_uid
    where dev_ok()
    union all
    select 'record'::text, null::uuid, r.best, r.from_uid, p.display_name, p.avatar, r.emoji, r.created_at
    from record_reactions r left join profiles p on p.id = r.from_uid
    where r.owner = auth.uid() and dev_ok()
  ) x order by 8 desc limit 50;
$$;
revoke execute on function public.my_reactions() from public, anon;
grant execute on function public.my_reactions() to authenticated;

-- ============================================================
-- Iššūkiai tarp draugų: kūrėjas pasirenka matą ir trukmę (7 / 30 d. nuo sukūrimo), kviečia draugus;
-- pakviestieji priima arba atsisako; kiekvienas dalyvis pats įrašo savo rezultatą (skaičiuojama jo telefone).
-- ============================================================
create table if not exists public.challenges (
  id         uuid primary key default gen_random_uuid(),
  owner      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  metric     text not null check (metric in ('sum','avg','best','days')),
  days       int  not null check (days in (7,30)),
  starts     date not null,
  ends       date not null,
  created_at timestamptz not null default now(),
  check (ends >= starts and ends - starts <= 31)
);
create table if not exists public.challenge_members (
  challenge_id uuid not null references public.challenges(id) on delete cascade,
  uid          uuid not null references auth.users(id) on delete cascade,
  status       text not null default 'pending' check (status in ('pending','accepted','declined')),
  score        numeric,
  n            int,
  updated_at   timestamptz not null default now(),
  primary key (challenge_id, uid)
);
create index if not exists challenge_members_uid on public.challenge_members(uid);

create or replace function public.ch_owner(cid uuid) returns uuid
language sql stable security definer set search_path = public as $$ select owner from challenges where id = cid; $$;
create or replace function public.ch_member(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from challenges c where c.id = cid and c.owner = auth.uid())
      or exists(select 1 from challenge_members m where m.challenge_id = cid and m.uid = auth.uid());
$$;
create or replace function public.ch_active_count() returns int
language sql stable security definer set search_path = public as $$ select count(*)::int from challenges where owner = auth.uid() and ends >= current_date; $$;
revoke execute on function public.ch_active_count() from public, anon;
grant execute on function public.ch_active_count() to authenticated;
create or replace function public.ch_size(cid uuid) returns int
language sql stable security definer set search_path = public as $$ select count(*)::int from challenge_members where challenge_id = cid; $$;
revoke execute on function public.ch_owner(uuid), public.ch_member(uuid), public.ch_size(uuid) from public, anon;
grant execute on function public.ch_owner(uuid), public.ch_member(uuid), public.ch_size(uuid) to authenticated;

alter table public.challenges enable row level security;
drop policy if exists ch_sel on public.challenges;
create policy ch_sel on public.challenges for select using (ch_member(id));
drop policy if exists ch_ins on public.challenges;
create policy ch_ins on public.challenges for insert with check (
  owner = auth.uid() and ch_active_count() < 10);
drop policy if exists ch_del on public.challenges;
create policy ch_del on public.challenges for delete using (owner = auth.uid());
drop policy if exists ch_dev on public.challenges;
create policy ch_dev on public.challenges as restrictive for all to authenticated using ((select dev_ok())) with check ((select dev_ok()));

alter table public.challenge_members enable row level security;
drop policy if exists cm_sel on public.challenge_members;
create policy cm_sel on public.challenge_members for select using (ch_member(challenge_id));
drop policy if exists cm_ins on public.challenge_members;
create policy cm_ins on public.challenge_members for insert with check (
  ch_owner(challenge_id) = auth.uid() and ch_size(challenge_id) < 20
  and ((uid = auth.uid() and status = 'accepted') or (uid <> auth.uid() and status = 'pending' and is_friend(uid))));
drop policy if exists cm_upd on public.challenge_members;
create policy cm_upd on public.challenge_members for update using (uid = auth.uid()) with check (uid = auth.uid());
drop policy if exists cm_del on public.challenge_members;
create policy cm_del on public.challenge_members for delete using (uid = auth.uid() or ch_owner(challenge_id) = auth.uid());
drop policy if exists cm_dev on public.challenge_members;
create policy cm_dev on public.challenge_members as restrictive for all to authenticated using ((select dev_ok())) with check ((select dev_ok()));
grant select, insert, delete on public.challenges to authenticated;
grant select, insert, update, delete on public.challenge_members to authenticated;

-- mano iššūkiai su dalyviais (vardas ir avataras – iš profilio); baigęsi senesni nei 14 d. nerodomi
drop function if exists public.my_challenges();
create or replace function public.my_challenges()
returns table(id uuid, owner uuid, metric text, days int, starts date, ends date, members jsonb)
language plpgsql volatile security definer set search_path = public as $$
begin
  delete from challenges c where c.ends < current_date - 14;   -- baigęsi seniau nei prieš 14 d. – ištrinami
  return query
  select c.id, c.owner, c.metric, c.days, c.starts, c.ends,
    coalesce((select jsonb_agg(jsonb_build_object('uid', m.uid, 'status', m.status, 'score', m.score, 'n', m.n,
                'name', p.display_name, 'av', p.avatar) order by m.score desc nulls last)
              from challenge_members m left join profiles p on p.id = m.uid where m.challenge_id = c.id), '[]'::jsonb)
  from challenges c
  where dev_ok() and ch_member(c.id)
  order by c.ends desc;
end $$;
revoke execute on function public.my_challenges() from public, anon;
grant execute on function public.my_challenges() to authenticated;
