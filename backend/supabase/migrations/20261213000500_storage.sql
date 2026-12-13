-- Private evidence bucket. Path: <order uuid>/<uploader uuid>/<sha256>. No public URLs; clients get
-- short-lived signed URLs. Objects are immutable for clients (the hash is committed on-chain).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('evidence', 'evidence', false, 20971520, array['image/jpeg', 'image/png', 'image/heic', 'application/pdf'])
on conflict (id) do nothing;

create policy evidence_objects_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'evidence'
  and (storage.foldername(name))[2] = auth.uid()::text
  and public.is_order_party_path((storage.foldername(name))[1])
);

create policy evidence_objects_read on storage.objects for select to authenticated using (
  bucket_id = 'evidence'
  and (public.is_order_party_path((storage.foldername(name))[1]) or public.is_staff('mediator'))
);
