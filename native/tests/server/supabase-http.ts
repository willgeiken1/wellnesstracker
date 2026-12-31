/** What the hosted project answers over HTTP, over a database of the test's own: the REST, sign-in and photo-storage requests
 * the account functions make. The replies follow PostgREST, down to a HEAD reply having no body, which is how a missing table
 * goes unsaid. Every REST request runs as service_role. */
export interface Database { rows(sql: string, role: 'service_role' | 'postgres'): Promise<Record<string, unknown>[]> }
const NAME = /^[a-z_]+$/, UUID = /^[0-9a-f-]{36}$/;
const reply = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

export function supabaseHttp(db: Database, signedIn: string, seen: string[] = []) {
  const answer = async (url: URL, method: string, body: string): Promise<Response> => {
    const path = url.pathname;
    if (path === '/auth/v1/user') return reply({ id: signedIn, aud: 'authenticated', identities: [] });
    if (path.startsWith('/auth/v1/admin/users/')) {
      const id = path.split('/').pop()!; if (!UUID.test(id)) return reply({ msg: 'bad id' }, 400);
      if ((await db.rows(`SELECT id FROM auth.users WHERE id='${id}'`, 'postgres')).length === 0) return reply({ code: 404, error_code: 'user_not_found', msg: 'User not found' }, 404);
      if (method === 'DELETE') { await db.rows(`DELETE FROM auth.users WHERE id='${id}'`, 'postgres'); return reply({}); }
      return reply({ id, aud: 'authenticated', identities: [] });
    }
    if (path.startsWith('/storage/v1/object/list/')) return reply([]);
    const table = path.replace('/rest/v1/', '').replace('rpc/', '');
    if (!path.startsWith('/rest/v1/') || !NAME.test(table)) return reply({ message: `not expected here: ${method} ${path}` }, 501);
    try {
      if (path.includes('/rpc/')) {
        const args = JSON.parse(body) as Record<string, string>;
        if ((await db.rows(`SELECT 1 AS n FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='${table}'`, 'postgres')).length === 0) return reply({ code: 'PGRST202', message: `Could not find the function public.${table}` }, 404);
        await db.rows(`SELECT public.${table}(${Object.entries(args).map(([k, v]) => { if (!NAME.test(k) || !UUID.test(v)) throw new Error('bad argument'); return `${k} => '${v}'`; }).join(',')}) AS out`, 'service_role');
        return reply(null, 204);
      }
      if ((await db.rows(`SELECT to_regclass('public.${table}') IS NOT NULL AS yes`, 'postgres'))[0].yes !== true)
        return reply({ code: 'PGRST205', details: null, hint: null, message: `Could not find the table 'public.${table}' in the schema cache` }, 404);
      const where = [...url.searchParams].filter(([k]) => !['select', 'limit', 'columns'].includes(k)).map(([k, v]) => {
        if (!NAME.test(k) || !/^eq\.[0-9a-f-]{36}$/.test(v)) throw new Error('bad filter'); return `${k}='${v.slice(3)}'`; }).join(' AND ') || 'true';
      if (method === 'DELETE') { if (where === 'true') throw new Error('delete without a filter'); await db.rows(`DELETE FROM public.${table} WHERE ${where}`, 'service_role'); return reply(null, 204); }
      const fields = url.searchParams.get('select') ?? '*', limit = Number(url.searchParams.get('limit') ?? 1000);
      if (!/^[a-z_]+$|^\*$/.test(fields)) throw new Error('bad fields');
      const rows = await db.rows(`SELECT ${fields} FROM public.${table} WHERE ${where} LIMIT ${limit}`, 'service_role');
      const total = Number((await db.rows(`SELECT count(*)::int AS n FROM public.${table} WHERE ${where}`, 'service_role'))[0].n);
      return reply(rows, rows.length < total ? 206 : 200, { 'Content-Range': `${rows.length ? `0-${rows.length - 1}` : '*'}/${total}` });
    } catch (e) { const { code, message } = e as { code?: string; message: string }; return reply({ code: code ?? 'XX000', message }, 400); }
  };
  return async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : String(input)), method = (init?.method ?? 'GET').toUpperCase();
    seen.push(`${method} ${url.pathname}`);
    const full = await answer(url, method === 'HEAD' ? 'GET' : method, typeof init?.body === 'string' ? init.body : '{}');
    return method === 'HEAD' ? new Response(null, { status: full.status, headers: full.headers }) : full;
  };
}
