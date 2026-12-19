# Free test site (Render + Neon)

A private test site for trying the ERP in a browser. **Demo only:** fictional sample branches,
test-mode payments (no card is charged), no messages sent. Never put Red Belt's real records here.

Cost: free. Render's free plan sleeps after 15 minutes without visitors; the next visit takes about a
minute to wake it. Neon's free database is enough for a demo.

## 1. Database (Neon), about 5 minutes

1. Go to neon.tech and sign up (Continue with GitHub is fine).
2. Create a project: any name, Postgres 16 or newer, the region nearest to you.
3. On the project dashboard click **Connect**, and copy the connection string. It starts with
   `postgresql://`. Keep this page open.

## 2. App (Render), about 10 minutes plus the first build

1. Go to render.com and sign up with GitHub. Allow Render to see the `test02` repository.
2. Click **New** → **Blueprint**, pick `test02`, and choose the branch `claude/dazzling-hawking-vwma8g`.
3. Render reads `render.yaml` and asks for two values:
   - `DEMO_DATABASE_URL`: paste the Neon connection string.
   - `DEMO_OWNER_EMAIL`: the email you will sign in with (any address you like).
4. Click **Apply**. The first build takes 10–15 minutes.
5. When the service shows **Live**, open its **Logs** and search for `temporary password`. Copy it.
6. Open the site address Render shows (`https://redbelt-erp-demo-….onrender.com`), sign in with your email
   and that temporary password, then choose your own password.

## What you will see

Three sample branches, nine activities and the nine built-in roles. Add a programme, a class and a few
students, then try attendance, memberships, invoices, payroll, bookings and stock (user manual).
The temporary password appears in the log only on the first start.

## If something goes wrong

- Build or start fails: copy the last lines of the Render log and send them to the developer.
- The page is slow the first time: the free service was asleep; wait a minute.
- To start again from empty: delete the Neon project, create a new one, paste its connection string
  into Render (Environment → `DEMO_DATABASE_URL`) and redeploy.
