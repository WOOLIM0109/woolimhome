-- The local review page opens only on the PC that claimed the session, so the
-- administrator now chooses that PC when requesting. Sessions with a target are
-- claimed only by that PC. Older rows (target is null) keep the old behaviour.
alter table public.portfolio_mockup_sessions add column if not exists target_worker_id text;
alter table public.portfolio_mockup_sessions drop constraint if exists portfolio_mockup_session_target_worker_format;
alter table public.portfolio_mockup_sessions add constraint portfolio_mockup_session_target_worker_format
 check (target_worker_id is null or target_worker_id ~ '^[a-z0-9][a-z0-9_-]{0,63}$');

create or replace function public.claim_portfolio_mockup_session(p_worker_id text) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare job public.portfolio_mockup_sessions%rowtype;
begin
 if p_worker_id is null or p_worker_id !~ '^[a-z0-9][a-z0-9_-]{0,63}$' then raise exception 'MOCKUP_WORKER_INVALID';end if;
 -- One live session per PC. Failures never auto-requeue; an admin starts a new request explicitly.
 perform pg_advisory_xact_lock(hashtextextended('mockup-session:'||p_worker_id,0));
 if exists(select 1 from public.portfolio_mockup_sessions where worker_id=p_worker_id and status in ('preparing','review','uploading')) then return null;end if;
 select * into job from public.portfolio_mockup_sessions
  where status='queued' and (target_worker_id is null or target_worker_id=p_worker_id)
  order by created_at for update skip locked limit 1;
 if not found then return null;end if;
 update public.portfolio_mockup_sessions set status='preparing',worker_id=p_worker_id,updated_at=now() where id=job.id returning * into job;
 return to_jsonb(job);
end;$$;
revoke all on function public.claim_portfolio_mockup_session(text) from public,anon,authenticated;
grant execute on function public.claim_portfolio_mockup_session(text) to service_role;
