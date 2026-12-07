-- Propositions d'activités et votes. À lancer commande par commande dans le SQL Editor si besoin.
create table if not exists public.ideas (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  author text not null check (author in ('Alice','Catherine','Sarah','Steven','Clément','Yuha')),
  title text not null check (char_length(title) between 1 and 120),
  details text check (char_length(details) <= 500),
  day text check (day in ('ven','sam','dim'))
);
create table if not exists public.votes (
  idea_id bigint not null references public.ideas(id) on delete cascade,
  voter text not null check (voter in ('Alice','Catherine','Sarah','Steven','Clément','Yuha')),
  value smallint not null check (value in (-1, 1)),
  updated_at timestamptz not null default now(),
  primary key (idea_id, voter)
);
alter table public.ideas enable row level security;
alter table public.votes enable row level security;
create policy "lire" on public.ideas for select to anon using (true);
create policy "proposer" on public.ideas for insert to anon with check (true);
create policy "lire" on public.votes for select to anon using (true);
create policy "voter" on public.votes for insert to anon with check (true);
create policy "changer" on public.votes for update to anon using (true) with check (true);
create policy "retirer" on public.votes for delete to anon using (true);
grant select, insert on public.ideas to anon;
grant select, insert, update, delete on public.votes to anon;
alter publication supabase_realtime add table public.ideas, public.votes;
