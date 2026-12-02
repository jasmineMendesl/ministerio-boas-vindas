begin;

revoke execute on function public.register_public_visitor(text, text) from service_role;
revoke execute on function public.register_public_visitor_details(text, text, date, boolean, text) from service_role;
revoke execute on function public.consume_public_visitor_rate_limit(text) from service_role;

commit;
