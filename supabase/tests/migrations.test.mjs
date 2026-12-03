// Applies Maroclist's SQL to a real Postgres (PGlite/WASM) with Supabase's auth primitives stubbed,
// then runs the seller-growth checks as PostgREST would (SET ROLE + JWT claims). Two setups:
//   production — public.properties reshaped to the state reported from prod (pg_policies / pg_trigger /
//                columns, 2026-10-17), asserted, then 20261016 applied TWICE (idempotency)
//   fresh      — schema.sql → 20261008 → 20261016, as a brand-new environment would get
// Run: npm run test:db
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const REPO = fileURLToPath(new URL("../..", import.meta.url));
const sql = (f) => readFileSync(`${REPO}/${f}`, "utf8");
const OWNER = "11111111-1111-1111-1111-111111111111";
const ADMIN = "22222222-2222-2222-2222-222222222222";
const OTHER = "33333333-3333-3333-3333-333333333333";
const all = [];

const SUPABASE_STUBS = `
  CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;
  CREATE SCHEMA auth; CREATE SCHEMA storage;
  CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, raw_user_meta_data jsonb DEFAULT '{}');
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $$;
  CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$
    SELECT coalesce(nullif(current_setting('request.jwt.claim.role', true), ''),
                    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'))::text $$;
  CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  INSERT INTO storage.buckets (id, name, public) VALUES ('property-images', 'property-images', true);
  CREATE TABLE storage.objects (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, bucket_id text, name text, owner uuid);
  ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
  CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
    SELECT (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
`;
const GRANTS = `
  GRANT USAGE ON SCHEMA public, auth, storage TO anon, authenticated;
  GRANT ALL ON ALL TABLES IN SCHEMA public, storage TO anon, authenticated;
  GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public, auth TO anon, authenticated;
`;
// Production's public.properties policies as reported (pg_policies). Bodies of the owner update/delete
// policies weren't given; auth.uid() = user_id is assumed.
const PROD_POLICIES = `
  DROP POLICY "Anyone can read active properties" ON public.properties;
  DROP POLICY "Auth users can insert properties" ON public.properties;
  DROP POLICY "Users can update own properties" ON public.properties;
  DROP POLICY "Users can delete own properties" ON public.properties;
  CREATE POLICY "Authenticated users insert" ON public.properties FOR INSERT WITH CHECK (true);
  CREATE POLICY "Owners delete own listings" ON public.properties FOR DELETE USING (auth.uid() = user_id);
  CREATE POLICY "Owners read own listings" ON public.properties FOR SELECT USING (auth.uid() = user_id);
  CREATE POLICY "Owners update own listings" ON public.properties FOR UPDATE USING (auth.uid() = user_id);
  CREATE POLICY "Public read active listings" ON public.properties FOR SELECT USING (is_active = true);
`;
// The rest of the reported prod state, asserted before migrating so the starting point can't drift
const PROD_STATE = {
  policies: ["Authenticated users insert", "Owners delete own listings", "Owners read own listings",
    "Owners update own listings", "Public read active listings"],
  triggers: ["properties_guard_partner:guard_partner_fields", "properties_updated_at:set_updated_at"],
  present: ["is_featured", "is_verified_partner", "partner_name", "import_batch_id", "source", "updated_at"],
  missing: ["highlight", "updated_by"],
};
// Production's storage.objects policies as read from pg_policies on 2026-12-02 (schema.sql makes the
// first three; the two duplicates were added in the dashboard). Bucket limits were both NULL.
const PROD_STORAGE_POLICIES = `
  CREATE POLICY "Authenticated users can upload images" ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (bucket_id = 'property-images');
  CREATE POLICY "Public can view property images" ON storage.objects FOR SELECT USING (bucket_id = 'property-images');
`;
const PROD_STORAGE_STATE = ["Auth users can upload images:INSERT", "Authenticated users can upload images:INSERT",
  "Public can view property images:SELECT", "Public images are viewable:SELECT", "Users can delete own images:DELETE"];
const storagePolicies = async (db) => (await db.query(`SELECT policyname || ':' || cmd AS p FROM pg_policies
  WHERE schemaname='storage' AND tablename='objects' ORDER BY policyname`)).rows.map((r) => r.p);

const inventory = async (db) => ({
  policies: (await db.query(`SELECT policyname FROM pg_policies WHERE schemaname='public' AND tablename='properties'
    ORDER BY policyname`)).rows.map((r) => r.policyname),
  triggers: (await db.query(`SELECT t.tgname || ':' || p.proname AS t FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
    WHERE t.tgrelid='public.properties'::regclass AND NOT t.tgisinternal ORDER BY 1`)).rows.map((r) => r.t),
  columns: (await db.query(`SELECT column_name FROM information_schema.columns WHERE table_schema='public'
    AND table_name='properties'`)).rows.map((r) => r.column_name),
});
// The query the user runs on prod to confirm Oct 8 is fully applied (every object it creates exists)
const OCT8_APPLIED = `SELECT to_regclass('public.admins') IS NOT NULL
  AND to_regprocedure('public.is_admin()') IS NOT NULL
  AND to_regprocedure('public.guard_partner_fields()') IS NOT NULL
  AND to_regclass('public.listing_alerts') IS NOT NULL
  AND to_regprocedure('public.unsubscribe_alert(uuid)') IS NOT NULL
  AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='properties'
              AND column_name='import_batch_id') AS oct8_applied`;

async function suite(setup) {
  const db = new PGlite();
  const results = [];
  const check = (name, ok, detail = "") => results.push({ setup, name, ok, detail });

  async function as(uid, q, params = [], role = "authenticated") {
    await db.exec("BEGIN");
    try {
      await db.query(`SET LOCAL ROLE ${role}`);
      if (uid) await db.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: uid, role })]);
      const r = await db.query(q, params);
      await db.exec("COMMIT");
      return r.rows;
    } catch (e) { await db.exec("ROLLBACK"); throw e; }
  }
  const tryAs = async (...a) => { try { return { rows: await as(...a) }; } catch (e) { return { error: e.message }; } };
  const upload = (uid, name, bucket = "property-images", role = "authenticated") =>
    tryAs(uid, "INSERT INTO storage.objects (bucket_id, name, owner) VALUES ($1, $2, $3)", [bucket, name, uid], role);
  const row = async (id) => (await db.query("SELECT * FROM public.properties WHERE id = $1", [id])).rows[0];
  const note = (p) => !!p.updated_by && p.updated_by !== p.user_id; // same rule as /my-listings
  const newListing = (uid, owner = uid) => tryAs(uid, `INSERT INTO public.properties (user_id, title, price, property_type, transaction_type, city)
    VALUES ($1, 'T', 100, 'apartment', 'sale', 'casablanca') RETURNING id`, [owner]);

  // ── Build the starting state ──
  await db.exec(SUPABASE_STUBS);
  await db.exec(sql("supabase/schema.sql"));
  await db.exec(sql("supabase/migrations/20261008_growth.sql"));
  await db.exec(GRANTS);
  await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${OWNER}','o@x'),('${ADMIN}','a@x'),('${OTHER}','x@x');
                 INSERT INTO public.admins (user_id) VALUES ('${ADMIN}');`);

  if (setup === "production") {
    await db.exec(PROD_POLICIES);
    const inv = await inventory(db);
    check("prod state: 5 reported policies", JSON.stringify(inv.policies) === JSON.stringify(PROD_STATE.policies), inv.policies.join(" | "));
    check("prod state: 2 reported triggers", JSON.stringify(inv.triggers) === JSON.stringify(PROD_STATE.triggers), inv.triggers.join(" | "));
    check("prod state: Oct 8 + base columns present", PROD_STATE.present.every((c) => inv.columns.includes(c)));
    check("prod state: highlight / updated_by missing", PROD_STATE.missing.every((c) => !inv.columns.includes(c)));
    check("prod state: Oct 8 detection query → true", (await db.query(OCT8_APPLIED)).rows[0].oct8_applied === true);
    // The hole being closed: before the migration, a user can create a listing owned by someone else
    const hole = await newListing(OTHER, OWNER);
    check("pre-migration: insert for someone else is allowed (the hole)", !!hole.rows, hole.error ?? "allowed");
    await db.exec("DELETE FROM public.properties");

    await db.exec(PROD_STORAGE_POLICIES);
    const sp = await storagePolicies(db);
    check("prod state: 5 reported storage policies", JSON.stringify(sp) === JSON.stringify(PROD_STORAGE_STATE), sp.join(" | "));
    const open = await upload(OTHER, `${OWNER}/x.jpg`);
    check("pre-migration: upload into someone else's folder is allowed (the hole)", !open.error, open.error ?? "allowed");
    await db.exec("DELETE FROM storage.objects");
  }

  const runs = setup === "production" ? 2 : 1;
  for (let i = 1; i <= runs; i++) {
    try { await db.exec(sql("supabase/migrations/20261016_seller_growth.sql")); check(`apply 20261016 (run ${i})`, true); }
    catch (e) { check(`apply 20261016 (run ${i})`, false, e.message); return results; }
  }
  if (setup === "production") {
    // Oct 8 is idempotent too — re-running it over prod must not break anything
    try { await db.exec(sql("supabase/migrations/20261008_growth.sql")); check("re-run 20261008 over prod state", true); }
    catch (e) { check("re-run 20261008 over prod state", false, e.message); }
  }

  // ── Inventory after migration ──
  const pols = (await db.query(`SELECT policyname, cmd, coalesce(qual,'') AS qual, coalesce(with_check,'') AS chk
    FROM pg_policies WHERE schemaname='public' AND tablename='properties' ORDER BY policyname`)).rows;
  const ownerRead = pols.filter((p) => p.cmd === "SELECT" && /auth\.uid\(\) = user_id/.test(p.qual));
  check("exactly one owner-read SELECT policy", ownerRead.length === 1, ownerRead.map((p) => p.policyname).join(", "));
  if (setup === "production") {
    const expected = ["Admins can read all properties", "Admins can update any property", "Authenticated users insert",
      "Owners delete own listings", "Owners read own listings", "Owners update own listings", "Public read active listings"];
    const names = pols.map((p) => p.policyname);
    check("policy set = prod 5 + 2 admin policies, no duplicates", JSON.stringify(names) === JSON.stringify(expected), names.join(" | "));
    const ins = pols.find((p) => p.policyname === "Authenticated users insert");
    check("insert policy tightened", /auth\.uid\(\) = user_id/.test(ins?.chk) && /is_admin/.test(ins?.chk), ins?.chk);
  }
  const trg = (await db.query(`SELECT tgname FROM pg_trigger WHERE tgrelid='public.properties'::regclass AND NOT tgisinternal ORDER BY tgname`)).rows.map((r) => r.tgname);
  check("triggers present, audit sorts last", trg.at(-1) === "properties_zz_audit" && trg.length === 5, trg.join(" | "));

  // ── Insert policy ──
  let r = await newListing(OTHER, OWNER);
  check("insert for someone else → rejected", !!r.error, r.error?.slice(0, 60) ?? "ALLOWED");
  r = await tryAs(null, `INSERT INTO public.properties (user_id, title, price, property_type, transaction_type, city)
    VALUES ($1, 'T', 100, 'apartment', 'sale', 'casablanca')`, [OWNER], "anon");
  check("anonymous (anon role) insert → rejected", !!r.error, r.error?.slice(0, 60) ?? "ALLOWED");
  r = await newListing(ADMIN, OWNER);
  check("admin inserts for someone else → allowed", !!r.rows?.length, r.error ?? "ok");
  if (r.rows?.length) await db.query("DELETE FROM public.properties WHERE id = $1", [r.rows[0].id]);

  // 7. Owner insert (spoofed updated_by / is_featured ignored)
  const ins = await as(OWNER, `INSERT INTO public.properties (user_id, title, price, property_type, transaction_type, city, updated_by, is_featured)
    VALUES ($1, 'T', 1500000, 'apartment', 'sale', 'casablanca', $2, true) RETURNING id`, [OWNER, ADMIN]);
  const id = ins[0].id;
  let p = await row(id);
  check("7. insert works, updated_by empty (spoof ignored)", p.updated_by === null, `updated_by=${p.updated_by}`);
  check("5a. non-admin insert with is_featured=true → false", p.is_featured === false);

  // 1. Owner edit
  let ret = await as(OWNER, "UPDATE public.properties SET price = 1450000 WHERE id = $1 AND user_id = $2 RETURNING id", [id, OWNER]);
  p = await row(id);
  check("1. owner edit → updated_by = owner, no note", ret.length === 1 && p.updated_by === OWNER && !note(p));

  // 2. Admin edit
  ret = await as(ADMIN, "UPDATE public.properties SET description = 'x' WHERE id = $1 RETURNING id", [id]);
  const ownerView = (await as(OWNER, "SELECT * FROM public.properties WHERE user_id = $1", [OWNER]))[0];
  check("2. admin edit → updated_by = admin, note on owner's list", ret.length === 1 && ownerView.updated_by === ADMIN && note(ownerView));

  // 3. Owner no-op save keeps note; real change clears it
  await as(OWNER, "UPDATE public.properties SET price = price WHERE id = $1 AND user_id = $2", [id, OWNER]);
  check("3a. owner no-op save keeps admin note (documented)", (await row(id)).updated_by === ADMIN);
  await as(OWNER, "UPDATE public.properties SET price = 1400000 WHERE id = $1 AND user_id = $2", [id, OWNER]);
  p = await row(id);
  check("3. owner saves again → note clears", p.updated_by === OWNER && !note(p));

  // 4. Admin flips featured only
  ret = await as(ADMIN, "UPDATE public.properties SET is_featured = true WHERE id = $1 RETURNING is_featured", [id]);
  p = await row(id);
  check("4. admin featured-only flip → updated_by unchanged", ret[0]?.is_featured === true && p.updated_by === OWNER);

  // 5. Non-admins can't change featured
  await as(OWNER, "UPDATE public.properties SET is_featured = false WHERE id = $1 AND user_id = $2", [id, OWNER]);
  check("5b. owner un-featuring own listing → blocked", (await row(id)).is_featured === true);
  ret = await as(OTHER, "UPDATE public.properties SET is_featured = false, price = 1 WHERE id = $1 RETURNING id", [id]);
  p = await row(id);
  check("5c. other user updating someone's listing → 0 rows", ret.length === 0 && p.is_featured && Number(p.price) === 1400000);

  // 6. Highlight
  await as(OWNER, "UPDATE public.properties SET highlight = $1 WHERE id = $2", ["  Vue mer\nproche   plage <script>alert(1)</script>  ", id]);
  p = await row(id);
  check("6a. line break + <script> cleaned", p.highlight === "Vue mer proche plage scriptalert(1)/script", JSON.stringify(p.highlight));
  await as(OWNER, "UPDATE public.properties SET highlight = $1 WHERE id = $2", ["x".repeat(80), id]);
  check("6b. 80 chars capped at 60", (await row(id)).highlight?.length === 60);
  await as(OWNER, "UPDATE public.properties SET highlight = $1 WHERE id = $2", ["a‮b\u0007c", id]);
  check("6c. bidi override + control char stripped", (await row(id)).highlight === "abc");
  await as(OWNER, "UPDATE public.properties SET highlight = NULL WHERE id = $1", [id]);
  check("6d. clearing saves NULL", (await row(id)).highlight === null);

  // Inactive listings
  await db.query("UPDATE public.properties SET is_active = false WHERE id = $1", [id]);
  ret = await as(OWNER, "UPDATE public.properties SET price = 1300000 WHERE id = $1 AND user_id = $2 RETURNING id", [id, OWNER]);
  check("x. owner edits own inactive listing", ret.length === 1);
  check("x. other user can't see an inactive listing", (await as(OTHER, "SELECT id FROM public.properties WHERE id = $1", [id])).length === 0);
  check("x. anon can't see an inactive listing", (await as(null, "SELECT id FROM public.properties WHERE id = $1", [id], "anon")).length === 0);
  ret = await as(ADMIN, "UPDATE public.properties SET price = 1250000 WHERE id = $1 RETURNING updated_by", [id]);
  check("x. admin edits inactive listing → note set", ret[0]?.updated_by === ADMIN);

  // ── Storage: uploads only into your own folder (20261202) ──
  for (let i = 1; i <= runs; i++) {
    try { await db.exec(sql("supabase/migrations/20261202_storage_own_folder.sql")); check(`apply 20261202 (run ${i})`, true); }
    catch (e) { check(`apply 20261202 (run ${i})`, false, e.message); return results; }
  }
  const sp = await storagePolicies(db);
  const expectedStorage = setup === "production"
    ? ["Public can view property images:SELECT", "Public images are viewable:SELECT", "Users can delete own images:DELETE", "Users upload to own folder:INSERT"]
    : ["Public images are viewable:SELECT", "Users can delete own images:DELETE", "Users upload to own folder:INSERT"];
  check("storage: one INSERT policy, read/delete untouched", JSON.stringify(sp) === JSON.stringify(expectedStorage), sp.join(" | "));
  let u = await upload(OWNER, `${OWNER}/1-a.jpg`);
  check("storage: owner uploads into own folder → allowed", !u.error, u.error ?? "ok");
  u = await upload(OTHER, `${OWNER}/2-b.jpg`);
  check("storage: upload into someone else's folder → rejected", !!u.error, u.error?.slice(0, 60) ?? "ALLOWED");
  u = await upload(OTHER, "root.html");
  check("storage: upload at bucket root (no folder) → rejected", !!u.error, u.error?.slice(0, 60) ?? "ALLOWED");
  u = await upload(OWNER, `${OWNER}/3-c.jpg`, "other-bucket");
  check("storage: upload to another bucket → rejected", !!u.error, u.error?.slice(0, 60) ?? "ALLOWED");
  u = await upload(null, `${OWNER}/4-d.jpg`, "property-images", "anon");
  check("storage: signed-out (anon role) upload → rejected", !!u.error, u.error?.slice(0, 60) ?? "ALLOWED");
  u = await upload(ADMIN, `${OWNER}/import-5.jpg`);
  check("storage: admin uploads into a user's folder (import) → allowed", !u.error, u.error ?? "ok");
  const del = await as(OTHER, "DELETE FROM storage.objects WHERE name = $1 RETURNING id", [`${OWNER}/1-a.jpg`]);
  check("storage: other user can't delete owner's photo", del.length === 0);
  const b = (await db.query("SELECT file_size_limit, allowed_mime_types FROM storage.buckets WHERE id = 'property-images'")).rows[0];
  check("storage: bucket capped at 20 MB, images only",
    Number(b.file_size_limit) === 20971520 && b.allowed_mime_types.includes("image/avif") && !b.allowed_mime_types.some((m) => /html|svg/.test(m)),
    JSON.stringify(b));

  // ── Example listings: only admins / dashboard SQL control is_example (20261202) ──
  for (let i = 1; i <= runs; i++) {
    try { await db.exec(sql("supabase/migrations/20261202_example_listings.sql")); check(`apply 20261202 example listings (run ${i})`, true); }
    catch (e) { check(`apply 20261202 example listings (run ${i})`, false, e.message); return results; }
  }
  const ex = await as(OWNER, `INSERT INTO public.properties (user_id, title, price, property_type, transaction_type, city, is_example)
    VALUES ($1, 'T', 100, 'apartment', 'sale', 'casablanca', true) RETURNING id`, [OWNER]);
  const exId = ex[0].id;
  const isEx = async () => (await row(exId)).is_example;
  check("example: owner insert with is_example=true → forced to false", (await isEx()) === false);
  await as(OWNER, "UPDATE public.properties SET is_example = true WHERE id = $1 AND user_id = $2", [exId, OWNER]);
  check("example: owner can't set is_example", (await isEx()) === false);
  ret = await as(ADMIN, "UPDATE public.properties SET is_example = true WHERE id = $1 RETURNING is_example", [exId]);
  check("example: admin can set is_example", ret[0]?.is_example === true && (await isEx()) === true);
  await as(OWNER, "UPDATE public.properties SET is_example = false, price = 99 WHERE id = $1 AND user_id = $2", [exId, OWNER]);
  p = await row(exId);
  check("example: owner can't clear is_example (other edits still save)", p.is_example === true && Number(p.price) === 99);
  ret = await as(ADMIN, "UPDATE public.properties SET is_example = false WHERE id = $1 RETURNING is_example", [exId]);
  check("example: admin can clear is_example", ret[0]?.is_example === false);
  await db.query("UPDATE public.properties SET is_example = true WHERE id = $1", [exId]);
  check("example: dashboard SQL (no JWT) can set is_example", (await isEx()) === true);
  const exIns = await db.query(`INSERT INTO public.properties (user_id, title, price, property_type, transaction_type, city, is_example)
    VALUES ($1, 'T', 100, 'apartment', 'sale', 'casablanca', true) RETURNING is_example`, [OWNER]);
  check("example: dashboard SQL insert keeps is_example=true", exIns.rows[0].is_example === true);
  const col = (await db.query(`SELECT is_nullable, column_default FROM information_schema.columns
    WHERE table_schema='public' AND table_name='properties' AND column_name='is_example'`)).rows[0];
  check("example: column NOT NULL DEFAULT false", col?.is_nullable === "NO" && col?.column_default === "false", JSON.stringify(col));

  // ── Guest sign-up profile (20261203). user_profiles exists only in production (not in schema.sql),
  //    so this runs on the production setup, starting from its pre-hotfix shape (email NOT NULL) ──
  if (setup === "production") {
    await db.exec(`CREATE TABLE public.user_profiles (id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
      email text NOT NULL UNIQUE, full_name text, user_type text, created_at timestamp DEFAULT now(), updated_at timestamp DEFAULT now())`);
    await db.exec(`CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER AS $$
      BEGIN INSERT INTO public.user_profiles (id, email, full_name) VALUES (new.id, new.email, new.raw_user_meta_data->>'full_name'); RETURN new; END; $$`);
    const G1 = "44444444-4444-4444-4444-444444444444", G2 = "55555555-5555-5555-5555-555555555555", G3 = "66666666-6666-6666-6666-666666666666";
    let g = await db.query(`INSERT INTO auth.users (id, email) VALUES ('${G1}', NULL)`).then(() => null, (e) => e.message);
    check("pre-hotfix: guest sign-up (no email) fails (the bug)", !!g, g ?? "succeeded");
    for (let i = 1; i <= 2; i++) {
      try { await db.exec(sql("supabase/migrations/20261203122214_guest_signup_profile.sql")); check(`apply 20261203 (run ${i})`, true); }
      catch (e) { check(`apply 20261203 (run ${i})`, false, e.message); return results; }
    }
    const prof = async (id) => (await db.query("SELECT email FROM public.user_profiles WHERE id = $1", [id])).rows[0];
    g = await db.query(`INSERT INTO auth.users (id, email) VALUES ('${G1}', NULL)`).then(() => null, (e) => e.message);
    check("guest sign-up (no email) → succeeds, profile with NULL email", !g && (await prof(G1))?.email === null, g ?? JSON.stringify(await prof(G1)));
    await db.query(`INSERT INTO auth.users (id, email) VALUES ('${G2}', '')`);
    check("empty-string email → stored as NULL", (await prof(G2))?.email === null);
    await db.query(`UPDATE auth.users SET email = 'guest@x' WHERE id = '${G1}'`);
    check("guest saves an email → copied to user_profiles", (await prof(G1))?.email === "guest@x");
    await db.query(`DELETE FROM public.user_profiles WHERE id = '${G2}'`);
    await db.query(`UPDATE auth.users SET email = 'g2@x' WHERE id = '${G2}'`);
    check("email change with no profile row → row created", (await prof(G2))?.email === "g2@x");
    g = await db.query(`INSERT INTO auth.users (id, email) VALUES ('${G3}', 'guest@x')`).then(() => null, (e) => e.message);
    check("profile insert error (duplicate email) doesn't block sign-up", !g && !(await prof(G3)), g ?? "ok, no profile row");
    await db.query(`UPDATE auth.users SET raw_user_meta_data = '{"x":1}' WHERE id = '${G1}'`);
    check("non-email update leaves profile alone", (await prof(G1))?.email === "guest@x");
  }

  return results;
}

for (const s of ["production", "fresh"]) all.push(...(await suite(s)));
for (const r of all) console.log(`${r.ok ? "PASS" : "FAIL"}  [${r.setup}] ${r.name}${r.detail ? `  — ${r.detail}` : ""}`);
const failed = all.filter((r) => !r.ok).length;
console.log(`\n${all.length - failed}/${all.length} passed`);
process.exit(failed ? 1 : 0);
