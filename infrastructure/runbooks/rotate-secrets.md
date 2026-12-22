# Change passwords and secrets

Changing credentials needs the owner's approval (CLAUDE.md). Do it at a quiet time.

| Secret                   | How                                                                                                                                 |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| `APP_DB_PASSWORD`        | Change it in `.env`, then `docker compose up -d`: the `migrate` job sets the new password and `api` restarts with it.               |
| `POSTGRES_PASSWORD`      | `docker compose exec db psql -U postgres -c "ALTER ROLE postgres PASSWORD '<new>'"`, then change `.env` and `docker compose up -d`. |
| `PAYMENT_WEBHOOK_SECRET` | Change it at the payment provider and in `.env` at the same time, then `docker compose up -d api`.                                  |
| A staff password         | In the app: Users → the person → Reset password (gives a one-time temporary password).                                              |
| Everyone's sessions      | Disabling a user ends their sessions; changing your own password ends your other sessions.                                          |

After a suspected leak: rotate the affected secret, review **Audit log** in the app, and follow
[incident-response.md](incident-response.md).
