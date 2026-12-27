-- Dollar Search: page layouts and pictures for research.
-- Run once in Supabase: SQL Editor -> New query -> paste this whole file -> Run. Safe to run again.

-- Pictures are stored in a bucket called "research-pictures": anyone can view them (like the research
-- itself), pictures only, up to 5 MB each.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('research-pictures', 'research-pictures', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = true, file_size_limit = 5242880, allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

-- Uploads go in a folder named after your account, and only you can add or remove files there.
drop policy if exists "upload your own research pictures" on storage.objects;
create policy "upload your own research pictures" on storage.objects for insert to authenticated
  with check (bucket_id = 'research-pictures' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "remove your own research pictures" on storage.objects;
create policy "remove your own research pictures" on storage.objects for delete to authenticated
  using (bucket_id = 'research-pictures' and (storage.foldername(name))[1] = auth.uid()::text);

-- How each research page is laid out: its style, and its parts in order.
alter table public.projects add column if not exists layout jsonb not null default '{}'::jsonb;
alter table public.projects drop constraint if exists projects_layout_check;
alter table public.projects add constraint projects_layout_check
  check (jsonb_typeof(layout) = 'object' and char_length(layout::text) <= 100000);
grant update (title, link, description, sources, tags, image, status, is_draft, published_at, pdf, collection, layout) on public.projects to authenticated;

-- The words on the page follow the same "keep it kind" rule as everything else.
create or replace function public.keep_layout_kind()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  words text;
begin
  if tg_op = 'UPDATE' and new.layout = old.layout then return new; end if;
  if jsonb_typeof(new.layout -> 'blocks') is distinct from 'array' then return new; end if;
  select string_agg(concat_ws(' ', t.b ->> 'text', t.b ->> 'caption'), ' ') into words
    from jsonb_array_elements(new.layout -> 'blocks') as t(b);
  if public.is_unkind(coalesce(words, ''), false) then
    raise exception 'Please keep it kind. Try saying that another way.';
  end if;
  return new;
end;
$$;
drop trigger if exists keep_layout_kind on public.projects;
create trigger keep_layout_kind before insert or update on public.projects
  for each row execute function public.keep_layout_kind();
