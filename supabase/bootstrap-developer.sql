-- Run after schema.sql and after creating the configured developer account in
-- Supabase Auth. Replace the email literal with branding.developer.email.
insert into public.user_access(user_id,email,name,role,access,branch_id,active)
select id, lower(email), coalesce(raw_user_meta_data->>'name','Developer'), 'admin', 'admin-all', null, true
from auth.users
where lower(email)=lower('replace-with-configured-developer-email@example.com')
on conflict(user_id) do update set role='admin',access='admin-all',active=true,updated_at=now();
