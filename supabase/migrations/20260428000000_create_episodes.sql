create table episodes (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid references auth.users not null,
  topic       text not null,
  duration    int not null,
  script      jsonb not null,
  audio_url   text not null,
  created_at  timestamptz default now()
);

alter table episodes enable row level security;

create policy "users can crud own episodes" on episodes
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create index episodes_user_id_created_at_idx on episodes (user_id, created_at desc);
