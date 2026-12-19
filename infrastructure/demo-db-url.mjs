// DEMO helper for demo-start.sh. Prints a database URL tidied from what was pasted:
//   node demo-db-url.mjs owner          the owner connection (direct host, no channel_binding)
//   node demo-db-url.mjs app <password>  the same database as the redbelt_app role
// Accepts Neon's string as copied, even with a leading "psql" and quotes.
const raw = (process.env.DEMO_DATABASE_URL ?? "").trim().replace(/^psql\s+/, "").replace(/^["']|["']$/g, "");
const u = new URL(raw);
u.hostname = u.hostname.replace("-pooler.", "."); // migrations cannot run through Neon's pooler
u.searchParams.delete("channel_binding");
if (!u.searchParams.has("sslmode") && !["localhost", "127.0.0.1"].includes(u.hostname))
  u.searchParams.set("sslmode", "require");
if (process.argv[2] === "app") {
  u.username = "redbelt_app";
  u.password = process.argv[3] ?? "";
}
process.stdout.write(u.toString());
