// Run with node tests/enrollment-db.cjs and @electric-sql/pglite installed
// in a test-only environment. No network, external database, or live data.
const { PGlite } = require('@electric-sql/pglite')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const assert = require('node:assert/strict')
const read = name => readFileSync(resolve(__dirname, name), 'utf8')
const starter = read('../migrations/20270101_starter.sql')
const enrollment = read('../migrations/20270102_enrollment.sql')
const setup = read('starter-db.sql').split('\n-- MIGRATE')
const id = n => '00000000-0000-0000-0000-' + String(n).padStart(12, '0')

async function run() {
  const db = new PGlite()
  const exec = sql => db.exec(sql)
  const scalar = async (sql, params = []) => (await db.query('select ' + sql + ' as value',params)).rows[0].value
  const asUser = n => exec("reset role; set role authenticated; set request.jwt.claim.sub='" + id(n) + "';")
  const denied = (expr, code = '42501') => assert.rejects(scalar(expr), err => err.code === code)
  const list = (search = '', offset = 0, limit = 25, plan = 'all') =>
    scalar('public.cpmreview_list_enrollments($1,$2,$3,$4)',[search,offset,limit,plan])
  const request = (plan,company = null) => scalar('public.cpmreview_request_plan($1,$2)',[plan,company])
  const own = () => scalar('public.cpmreview_my_plan()')
  const directory = 'public.cpmreview_list_enrollments()'
  const canView = 'public.cpmreview_can_view_enrollments()'
  const privilegeSnapshot = () => scalar(`jsonb_build_object(
    'grants',(select jsonb_agg(to_jsonb(g) order by g.user_id) from cpmr_starter_private.grants g),
    'members',(select jsonb_agg(to_jsonb(m) order by m.org_id,m.user_id) from public.organization_members m),
    'invites',(select count(*) from public.invitations),
    'shares',(select count(*) from public.project_access))`)
  try {
    // Reuse the full Starter regression fixture, including invite acceptance,
    // legacy permissions and a real synthetic Starter project.
    for (const sql of [setup[0],starter,setup[1],starter,setup[2]]) await exec(sql)
    await exec(`alter table auth.users
      add column created_at timestamptz default now(),
      add column raw_user_meta_data jsonb,
      add column deleted_at timestamptz,
      add column banned_until timestamptz;
      update auth.users set raw_user_meta_data='{"name":"Pending","cpmreview_signup":"public","company":"Hold","cpmreview_plan":"company"}'
        where id='${id(5)}';
      insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values
        ('${id(7)}','legacy@example.invalid',now(),'{"name":"Public Legacy","account_type":"personal","role":"Project Manager","company":""}'),
        ('${id(8)}','new@example.invalid',now(),'{"name":"Jo","cpmreview_signup":"public","company":"Delta_100%","cpmreview_plan":"pro","role":"operator","private":"do not return"}'),
        ('${id(9)}','norequest@example.invalid',now(),'{"name":"Private member"}'),
        ('${id(10)}','deleted@example.invalid',now(),'{"name":"Deleted","cpmreview_signup":"public"}'),
        ('${id(11)}','old@example.invalid',now(),'{"name":"Old account","account_type":"personal","role":"Project Manager","company":""}'),
        ('${id(12)}','invalid@example.invalid',now(),'{"name":"Unknown","cpmreview_signup":"public","cpmreview_plan":"operator"}');
      update auth.users set deleted_at=now() where id='${id(10)}';
      update auth.users set created_at=now()-interval '1 year' where id='${id(11)}';`)
    const original = await privilegeSnapshot()
    await exec(enrollment)
    await exec(enrollment)
    await exec('set role anon;')
    for (const expr of [canView,directory,'public.cpmreview_my_plan()', "public.cpmreview_request_plan('pro')"]) await denied(expr)
    for (const user of [1,2,3,4,5,7,8,10]) {
      await asUser(user)
      assert.equal(await scalar(canView),false)
      await denied(directory)
      await denied('(select count(*) from cpmr_starter_private.enrollment)')
      await denied('(select count(*) from cpmr_starter_private.plan_requests)')
    }
    for (const user of [5,10]) {
      await asUser(user)
      await denied("public.cpmreview_request_plan('company')")
      await denied('public.cpmreview_my_plan()')
    }
    await asUser(6)
    assert.equal(await scalar(canView),true)
    const all = await scalar(directory)
    assert.equal(all.total,5)
    assert.deepEqual(all.rows.map(r=>r.user_id).sort(), [3,5,7,8,12].map(id))
    assert.equal((await list('pending')).rows[0].verified,false)
    assert.equal((await list('legacy')).rows[0].plan,'free')
    assert.equal((await list('invalid@')).rows[0].plan,'free')
    assert.equal((await list('',0,25,'company')).total,1)
    assert.deepEqual(await list('',999), {total:5, rows:[]})
    assert.equal((await list('DELTA_')).total,1)
    assert.equal((await list('%')).total,1)
    assert.equal((await list("O'Neil")).total,0)
    const row = (await list('new@')).rows[0]
    assert.equal(row.requested_at,row.created_at)
    assert.equal(row.member,false)
    assert.deepEqual(Object.keys(row).sort(),['company','created_at','email','member','name','plan','requested_at','user_id','verified'])
    assert(!JSON.stringify(all).includes('do not return'))
    await denied("public.cpmreview_list_enrollments(p_plan=>'operator')",'22023')
    await asUser(3)
    assert.deepEqual(await own(),{plan:'free',requested_at:null,company:null})
    await denied("public.cpmreview_request_plan('admin')",'22023')
    await denied('public.cpmreview_request_plan(null)','22023')
    await denied("public.cpmreview_request_plan('pro',repeat('X',161))",'22023')
    const pro = await request('pro',' A\nCompany  ')
    assert.equal(pro.company,'A Company')
    assert.deepEqual(await own(),pro)
    assert.deepEqual(await request('pro'),pro)
    assert.equal((await request('company')).company,'A Company')
    assert.equal(await scalar('public.cpmreview_access()'),'free')
    await asUser(8)
    assert.equal((await own()).company,'Delta_100%')
    await asUser(1)
    assert.equal((await request('pro')).plan,'pro')
    assert.equal(await scalar('public.cpmreview_access()'),'member')
    await denied(directory)
    await asUser(6)
    assert.equal((await list('member@')).rows[0].member,true)
    assert.equal((await list('',0,25,'company')).total,2)
    await request('company','Staff request')
    assert.equal((await list('staff request')).total,1)
    await exec('reset role;')
    await exec(enrollment)
    assert.deepEqual(await privilegeSnapshot(),original)
    await exec(`insert into auth.users(id,email,raw_user_meta_data)
      select gen_random_uuid(),'page-'||n||'@example.invalid','{"cpmreview_signup":"public"}'::jsonb
      from generate_series(1,101) n;`)
    await asUser(6)
    const first = await list('page-',0,500)
    const last = await list('page-',100,500)
    assert.equal(first.total,101)
    assert.equal(first.rows.length,100)
    assert.equal(last.rows.length,1)
    assert.equal(new Set([...first.rows,...last.rows].map(r=>r.user_id)).size,101)
    await exec(`reset role; update auth.users set banned_until=now()+interval '1 hour' where id='${id(6)}';`)
    await asUser(6)
    await denied(directory)
    await exec(`reset role; update auth.users set banned_until=null where id='${id(6)}'; delete from cpmr_starter_private.grants where user_id='${id(6)}';`)
    await asUser(6)
    await denied(directory)
    assert.equal(await scalar(canView),false)
    await exec(`reset role; insert into cpmr_starter_private.grants(user_id, source) values ('${id(9)}', 'operator');`)
    await asUser(9)
    assert.equal(await scalar(canView),true)
    assert((await scalar(directory)).total > 100)
    console.log('PASS enrollment directory, legacy accounts, operator scope, caller-only requests, pagination and unchanged grants')
  } finally { await db.close() }
}
run().catch(err=>{console.error(err.message,err.code,err.where,err.stack);process.exitCode=1})
