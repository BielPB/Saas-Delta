import { it, expect } from "vitest";
import { admin } from "./helpers";

it("mantém RLS nas tabelas públicas e reserva privilégios administrativos do banco", async () => {
  const rows = await admin(q => q(`
    select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and
      (not c.relrowsecurity or has_table_privilege('authenticated', c.oid, 'TRUNCATE')
       or has_table_privilege('anon', c.oid, 'TRUNCATE'))
  `));
  expect(rows).toEqual([]);
});
