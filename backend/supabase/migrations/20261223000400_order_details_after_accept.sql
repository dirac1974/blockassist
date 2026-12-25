-- S1: order notes (addresses) were readable by the lister as soon as someone ordered, and still after
-- a cancellation: a bait listing collected home addresses. Now only the assistant who accepted reads
-- them, only while the order is active; a mediator only during an open case (S8).

drop policy order_details_read on public.order_details;
create policy order_details_read on public.order_details for select to authenticated using (
  customer_profile_id = auth.uid()
  or exists (
    select 1 from public.orders o
    where o.order_id = order_details.order_id
      and o.customer_profile_id = order_details.customer_profile_id
      and (
        (o.assistant_profile_id = auth.uid() and o.state in ('in_progress', 'awaiting_acceptance', 'disputed'))
        or public.is_case_mediator(o.id)
      )
  )
);
