-- Confirm reviewed images before a manuscript exists. Keep the same atomic
-- image/history write and revision guards; drafting still requires an admin.
create or replace function public.activate_portfolio_image_set(
  p_work_item_id uuid, p_expected_updated_at timestamptz, p_expected_active_set_id uuid,
  p_expected_metadata jsonb, p_next_metadata jsonb, p_manifest jsonb,
  p_operation text, p_actor text, p_activated_at timestamptz
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  item public.content_work_items%rowtype;
  set_id uuid;
  old_set_id uuid;
  existing_manifest jsonb;
  old_review_assets jsonb;
  mutable_keys text[] := array['generated','portfolioAssets','portfolioImageSet','portfolioThumbnailVersion','portfolioMockup','manualMockupOverride','styleRevision'];
  asset jsonb;
  ordinal bigint;
  next_timestamp timestamptz;
  has_generated boolean;
begin
  if p_operation not in ('activate','restore') or p_actor is null or length(trim(p_actor)) = 0
    or length(p_actor) > 100 or p_activated_at is null then
    raise exception 'IMAGE_SET_INVALID_COMMIT';
  end if;
  select * into item from public.content_work_items where id = p_work_item_id for update;
  if not found or item.format <> 'portfolio' then raise exception 'IMAGE_SET_WORK_ITEM_NOT_FOUND'; end if;
  old_set_id := nullif(item.metadata #>> '{portfolioImageSet,activeSetId}', '')::uuid;
  set_id := (p_manifest ->> 'setId')::uuid;
  select manifest into existing_manifest from public.portfolio_image_sets where id = set_id and work_item_id = p_work_item_id;
  if old_set_id = set_id and existing_manifest = p_manifest then
    return jsonb_build_object('workItemId',p_work_item_id,'activeSetId',set_id,'updatedAt',item.updated_at);
  end if;
  if item.status = 'published' then raise exception 'IMAGE_SET_PUBLISHED_LOCKED'; end if;
  -- These values come from the current manuscript after its four image slots
  -- have been matched again. They guard changes during this write, not the
  -- revision recorded when the image set was first created.
  if item.metadata is distinct from p_expected_metadata
    or item.updated_at is distinct from p_expected_updated_at then
    raise exception 'IMAGE_SET_REVISION_CONFLICT';
  end if;
  if old_set_id is distinct from p_expected_active_set_id then
    raise exception 'IMAGE_SET_REVISION_CONFLICT';
  end if;
  if p_manifest ->> 'workItemId' is distinct from p_work_item_id::text
    or p_manifest ->> 'version' is distinct from '1'
    or jsonb_typeof(p_manifest -> 'assets') is distinct from 'array'
    or jsonb_array_length(p_manifest -> 'assets') <> 5
    or coalesce(p_manifest #>> '{approval,manifestHash}', '') !~ '^[a-f0-9]{64}$'
    or p_manifest #>> '{approval,outputInspected}' is distinct from 'true'
    or coalesce(length(trim(p_manifest #>> '{approval,approvedBy}')),0) = 0 then
    raise exception 'IMAGE_SET_INVALID_MANIFEST';
  end if;
  has_generated := item.metadata -> 'generated' is not null
    and item.metadata -> 'generated' <> 'null'::jsonb;
  if has_generated and (jsonb_typeof(item.metadata -> 'generated') is distinct from 'object'
    or jsonb_typeof(item.metadata #> '{generated,bodyHtml}') is distinct from 'string') then
    raise exception 'IMAGE_SET_BODY_REQUIRED';
  end if;
  -- With no manuscript, preserve its exact absence (including JSON null) and
  -- editorial stamps. Existing manuscripts may change only their image URLs.
  if not has_generated then
    if p_next_metadata -> 'generated' is distinct from item.metadata -> 'generated'
      or p_next_metadata -> 'styleRevision' is distinct from item.metadata -> 'styleRevision' then
      raise exception 'IMAGE_SET_PROTECTED_FIELDS_CHANGED';
    end if;
  elsif jsonb_typeof(p_next_metadata #> '{generated,bodyHtml}') is distinct from 'string'
    or ((p_next_metadata -> 'generated') - 'bodyHtml') is distinct from ((item.metadata -> 'generated') - 'bodyHtml') then
    raise exception 'IMAGE_SET_PROTECTED_FIELDS_CHANGED';
  end if;
  -- The service validates exact template/geometry/receipt/hash. This
  -- service-role-only RPC also protects all unrelated work-item metadata.
  if (p_next_metadata - mutable_keys) is distinct from (item.metadata - mutable_keys)
    or p_next_metadata ? 'portfolioThumbnailVersion'
    or (case when has_generated then
      ((p_next_metadata -> 'styleRevision') - 'fingerprint') is distinct from ((item.metadata -> 'styleRevision') - 'fingerprint')
      else false end)
    or p_next_metadata -> 'portfolioAssets' is distinct from p_manifest -> 'assets'
    or p_next_metadata #>> '{portfolioImageSet,activeSetId}' is distinct from set_id::text
    or p_next_metadata #>> '{portfolioImageSet,manifestHash}' is distinct from p_manifest #>> '{approval,manifestHash}' then
    raise exception 'IMAGE_SET_PROTECTED_FIELDS_CHANGED';
  end if;
  for asset, ordinal in select value, ordinality from jsonb_array_elements(p_manifest -> 'assets') with ordinality loop
    if asset ->> 'kind' is distinct from (case when ordinal = 1 then 'thumbnail' else 'body_image' end)
      or asset ->> 'bucket' is distinct from 'portfolio-rendered'
      or asset ->> 'path' is distinct from ('verified-local/' || p_work_item_id::text || '/' || set_id::text || '/' || (ordinal - 1)::text || '.png')
      or asset ->> 'url' is distinct from ('/api/admin/assets?bucket=portfolio-rendered&path=verified-local%2F' || p_work_item_id::text || '%2F' || set_id::text || '%2F' || (ordinal - 1)::text || '.png')
      or coalesce(asset ->> 'sha256', '') !~ '^[a-f0-9]{64}$'
      or (asset ->> 'width')::integer is distinct from (case when ordinal = 1 then 1080 else 1600 end)
      or (asset ->> 'height')::integer is distinct from (case when ordinal = 1 then 1080 else 900 end) then
      raise exception 'IMAGE_SET_INVALID_ASSET';
    end if;
  end loop;
  select manifest into existing_manifest from public.portfolio_image_sets where id = set_id;
  if found and existing_manifest is distinct from p_manifest then raise exception 'IMAGE_SET_ID_REUSED'; end if;
  if p_operation = 'restore' and existing_manifest is null then raise exception 'IMAGE_SET_RESTORE_NOT_FOUND'; end if;
  insert into public.portfolio_image_sets(id,work_item_id,manifest)
    values(set_id,p_work_item_id,p_manifest) on conflict(id) do nothing;
  -- Re-check after a possible concurrent insert of the same immutable ID.
  if (select manifest from public.portfolio_image_sets where id=set_id) is distinct from p_manifest then
    raise exception 'IMAGE_SET_ID_REUSED';
  end if;
  select coalesce(jsonb_agg(to_jsonb(a) order by a.sort_order,a.created_at),'[]'::jsonb)
    into old_review_assets from public.content_review_assets a where a.work_item_id=p_work_item_id;
  insert into public.portfolio_image_set_activations(work_item_id,set_id,previous_set_id,operation,actor,previous_metadata,previous_review_assets,created_at)
    values(p_work_item_id,set_id,old_set_id,p_operation,p_actor,item.metadata,old_review_assets,p_activated_at);
  perform set_config('woolim.verified_image_write','on',true);
  delete from public.content_review_assets where work_item_id=p_work_item_id and asset_type in ('thumbnail','body_image');
  insert into public.content_review_assets(work_item_id,asset_type,public_url,sort_order,approved,review_note,image_set_id)
    select p_work_item_id,value ->> 'kind',value ->> 'url',(ordinality-1)::integer,true,
      value ->> 'caption',set_id from jsonb_array_elements(p_manifest -> 'assets') with ordinality;
  -- An image-only work item now waits for the admin to request its manuscript.
  -- Title, summary, schedule, URL, publication and job queues stay untouched.
  next_timestamp := greatest(p_activated_at, item.updated_at + interval '1 microsecond');
  update public.content_work_items set metadata=p_next_metadata,
    status=case when has_generated then item.status else 'draft_waiting' end,
    updated_at=next_timestamp where id=p_work_item_id;
  return jsonb_build_object('workItemId',p_work_item_id,'activeSetId',set_id,'updatedAt',next_timestamp);
end;
$$;
revoke all on function public.activate_portfolio_image_set(uuid,timestamptz,uuid,jsonb,jsonb,jsonb,text,text,timestamptz) from public, anon, authenticated;
grant execute on function public.activate_portfolio_image_set(uuid,timestamptz,uuid,jsonb,jsonb,jsonb,text,text,timestamptz) to service_role;

