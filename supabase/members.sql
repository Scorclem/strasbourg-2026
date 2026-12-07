-- Prénoms réservés (un téléphone par prénom) et présence en ligne.
-- La table n'est pas lisible directement : tout passe par les fonctions ci-dessous,
-- pour que l'identifiant des téléphones (device_id) ne soit jamais exposé.
create table if not exists public.members (
  name text primary key check (name in ('Alice','Catherine','Sarah','Steven','Clément','Yuha')),
  device_id text not null,
  last_seen timestamptz not null default now()
);
alter table public.members enable row level security;
revoke all on public.members from anon, authenticated;

-- Réserver un prénom. Réponse : 'ok', 'taken' (pris par un autre téléphone) ou 'invalid'.
-- Un prénom inutilisé depuis 7 jours peut être repris.
create or replace function public.claim_name(p_name text, p_device text) returns text
language plpgsql security definer set search_path = public as $$
declare cur public.members;
begin
  if p_name not in ('Alice','Catherine','Sarah','Steven','Clément','Yuha') or coalesce(length(p_device),0) < 10 then return 'invalid'; end if;
  insert into public.members(name, device_id) values (p_name, p_device) on conflict (name) do nothing;
  select * into cur from public.members where name = p_name for update;
  if cur.device_id <> p_device then
    if cur.last_seen < now() - interval '7 days' then
      update public.members set device_id = p_device, last_seen = now() where name = p_name;
    else
      return 'taken';
    end if;
  else
    update public.members set last_seen = now() where name = p_name;
  end if;
  delete from public.members where device_id = p_device and name <> p_name; -- un téléphone = un prénom
  return 'ok';
end $$;

-- Signal « je suis là » (toutes les 25 s). Réponse : 'ok' ou 'lost' si le prénom n'est plus à ce téléphone.
create or replace function public.heartbeat(p_name text, p_device text) returns text
language plpgsql security definer set search_path = public as $$
begin
  update public.members set last_seen = now() where name = p_name and device_id = p_device;
  if found then return 'ok'; end if;
  return 'lost';
end $$;

-- Quitter la page : on n'est plus « en ligne », mais le prénom reste réservé.
create or replace function public.leave(p_name text, p_device text) returns void
language sql security definer set search_path = public as $$
  update public.members set last_seen = least(last_seen, now() - interval '2 minutes') where name = p_name and device_id = p_device;
$$;

-- Qui est pris, qui est en ligne (vu dans les 70 dernières secondes).
create or replace function public.who() returns table(name text, online boolean)
language sql security definer set search_path = public as $$
  select m.name, m.last_seen > now() - interval '70 seconds' from public.members m;
$$;

grant execute on function public.claim_name(text, text), public.heartbeat(text, text), public.leave(text, text), public.who() to anon;
