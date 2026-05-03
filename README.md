# Shared Holiday Expenses

A simple static web app for a small group of friends to track shared holiday expenses.

## What it does

- Shared password gate for friends
- Multiple holidays or events
- Different attendees per holiday
- Expenses with payer, amount, description, and custom split participants
- Optional custom per-person split amounts for uneven bills
- Automatic balances and suggested repayments
- Local browser storage by default
- Optional Supabase live sync so everyone sees the same data
- GitHub Pages compatible

## Important security note

The shared password in this app is a convenience gate, not strong security. Because GitHub Pages serves static files, anyone who can inspect the source can eventually find the password and Supabase config. This is suitable for a small trusted group, not sensitive financial records.

## Change the shared password

Open `app.js` and change:

```js
const SHARED_PASSWORD = "Respect";
```

## Run locally

Because the app uses JavaScript modules, serve the folder with a small local web server rather than opening `index.html` directly.

If you have Python installed:

```powershell
python -m http.server 8000
```

Then open:

```text
http://localhost:8000
```

## Custom expense splits

When adding an expense, leave the per-person amount boxes blank to split the bill equally between selected people. To split unevenly, enter an amount for every selected person. The custom amounts must add up to the total expense.

## Enable shared live data with Supabase

1. Go to the Supabase dashboard.
2. Create a project.
3. Open Project Settings, then API.
4. Copy the Project URL and publishable key.
5. In `app.js`, set `SUPABASE_URL` and `SUPABASE_KEY`.
6. Open the SQL Editor.
7. Run the setup SQL below.

```sql
create table if not exists public.app_state (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

insert into public.app_state (id, data)
values (
  'main',
  '{"holidays": [], "activeHolidayId": ""}'::jsonb
)
on conflict (id) do nothing;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists set_app_state_updated_at on public.app_state;

create trigger set_app_state_updated_at
before update on public.app_state
for each row
execute function public.set_updated_at();

alter table public.app_state enable row level security;

drop policy if exists "Allow public read app state" on public.app_state;
drop policy if exists "Allow public update app state" on public.app_state;

create policy "Allow public read app state"
on public.app_state
for select
to anon
using (id = 'main');

create policy "Allow public update app state"
on public.app_state
for update
to anon
using (id = 'main')
with check (id = 'main');

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'app_state'
  ) then
    alter publication supabase_realtime add table public.app_state;
  end if;
end;
$$;
```

If realtime does not work straight away, check Database, Publications, then `supabase_realtime`, and make sure `app_state` is enabled.

These policies make the shared app row publicly readable and writable if someone discovers your Supabase project details. For better protection, use Supabase Auth or host a small backend instead of GitHub Pages alone.

## Publish with GitHub Pages

1. Create a GitHub repository.
2. Commit and push these files.
3. In GitHub, open the repository settings.
4. Go to Pages.
5. Choose deploy from branch.
6. Select your main branch and `/root` folder.
7. Save and wait for the Pages URL.

## Files

- `index.html`: app layout
- `styles.css`: responsive styling
- `app.js`: app logic, password, calculations, local storage, and Supabase sync
