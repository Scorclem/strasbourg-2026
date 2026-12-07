-- À coller dans Supabase > SQL Editor > New query, puis « Run ».
create table if not exists public.messages (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  author text not null check (author in ('Alice','Catherine','Sarah','Steven','Clément','Yuha')),
  body text not null check (char_length(body) between 1 and 2000),
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180)
);

alter table public.messages enable row level security;

-- La clé « anon » n'est visible qu'après avoir tapé le code du site (elle est chiffrée dans la page).
drop policy if exists "lire" on public.messages;
drop policy if exists "ecrire" on public.messages;
create policy "lire"   on public.messages for select to anon using (true);
create policy "ecrire" on public.messages for insert to anon with check (true);
-- Pas de policy update/delete : personne ne peut modifier ou effacer un message depuis le site.

-- Temps réel

alter publication supabase_realtime add table public.messages;


-- Les nouveaux projets Supabase ne donnent aucun droit par défaut au rôle anon.
grant select, insert on public.messages to anon;
