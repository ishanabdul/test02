-- Phase 8: integration ports (PGW-001..004, NTF-001..003). Provider-neutral tables; the only adapters
-- built so far are labelled test adapters (sandbox payments, message log). Nothing real is sent or charged.

-- Messages: every attempt is logged, including the ones skipped for lack of opt-in.
CREATE TABLE "notification_log" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "branch_id" UUID NOT NULL,
    "student_id" UUID,
    "guardian_id" UUID,
    "channel" TEXT NOT NULL,
    "template_key" TEXT NOT NULL,
    "recipient" TEXT,
    "body" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "skip_reason" TEXT,
    "provider" TEXT NOT NULL,
    "provider_message_id" TEXT,
    "error" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "created_by" UUID,
    CONSTRAINT "notification_log_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "notification_log_channel" CHECK (channel IN ('whatsapp', 'email')),
    CONSTRAINT "notification_log_status" CHECK (status IN ('simulated', 'sent', 'failed', 'skipped')),
    CONSTRAINT "notification_log_skip" CHECK ((status = 'skipped') = (skip_reason IS NOT NULL))
);
CREATE INDEX "notification_log_branch_id_created_at_idx" ON "notification_log"("branch_id", "created_at");
CREATE INDEX "notification_log_student_id_idx" ON "notification_log"("student_id");
ALTER TABLE "notification_log" ADD CONSTRAINT "notification_log_branch_id_fkey"
  FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "notification_log" ADD CONSTRAINT "notification_log_student_id_fkey"
  FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "notification_log" ADD CONSTRAINT "notification_log_guardian_id_fkey"
  FOREIGN KEY ("guardian_id") REFERENCES "guardians"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Online payments: pending until a verified provider event says otherwise.
CREATE TABLE "payment_intents" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "branch_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "amount" NUMERIC(14,3) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "provider" TEXT NOT NULL,
    "provider_ref" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "payment_id" UUID,
    "failure_reason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    CONSTRAINT "payment_intents_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "payment_intents_amount" CHECK (amount > 0),
    CONSTRAINT "payment_intents_status" CHECK (status IN ('pending', 'succeeded', 'failed', 'cancelled')),
    CONSTRAINT "payment_intents_paid" CHECK ((status = 'succeeded') = (payment_id IS NOT NULL))
);
CREATE UNIQUE INDEX "payment_intents_provider_provider_ref_key" ON "payment_intents"("provider", "provider_ref");
CREATE INDEX "payment_intents_invoice_id_idx" ON "payment_intents"("invoice_id");
CREATE INDEX "payment_intents_branch_id_idx" ON "payment_intents"("branch_id");
ALTER TABLE "payment_intents" ADD CONSTRAINT "payment_intents_branch_id_fkey"
  FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_intents" ADD CONSTRAINT "payment_intents_student_id_fkey"
  FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_intents" ADD CONSTRAINT "payment_intents_invoice_id_fkey"
  FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_intents" ADD CONSTRAINT "payment_intents_payment_id_fkey"
  FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Only a pending intent can change, and only to a final status (PGW-003, PGW-004).
CREATE FUNCTION payment_intents_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'pending' THEN
    RAISE EXCEPTION 'payment intent % is already %', OLD.id, OLD.status USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.amount <> OLD.amount OR NEW.currency <> OLD.currency OR NEW.invoice_id <> OLD.invoice_id
     OR NEW.provider_ref <> OLD.provider_ref OR NEW.branch_id <> OLD.branch_id THEN
    RAISE EXCEPTION 'payment intent details cannot change' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payment_intents_guard BEFORE UPDATE ON payment_intents FOR EACH ROW EXECUTE FUNCTION payment_intents_guard();

-- Raw provider events, stored before processing; one row per provider event id (replay protection).
CREATE TABLE "webhook_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "branch_id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "intent_id" UUID NOT NULL,
    "payload" JSONB NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "result" TEXT NOT NULL,
    CONSTRAINT "webhook_events_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "webhook_events_provider_event_id_key" ON "webhook_events"("provider", "event_id");
ALTER TABLE "webhook_events" ADD CONSTRAINT "webhook_events_intent_id_fkey"
  FOREIGN KEY ("intent_id") REFERENCES "payment_intents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "webhook_events" ADD CONSTRAINT "webhook_events_branch_id_fkey"
  FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A verified webhook has no signed-in user. This returns just enough to scope the work to the
-- intent's branch; it reveals nothing else, and the caller must already have checked the signature.
CREATE FUNCTION payment_intent_owner(p_provider text, p_ref text)
RETURNS TABLE (intent_id uuid, branch_id uuid, created_by uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT id, branch_id, created_by FROM payment_intents WHERE provider = p_provider AND provider_ref = p_ref
$$;
REVOKE ALL ON FUNCTION payment_intent_owner(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION payment_intent_owner(text, text) TO redbelt_app;

-- History is never deleted; the message log and provider events are never changed either.
CREATE TRIGGER notification_log_no_delete BEFORE DELETE ON notification_log FOR EACH ROW EXECUTE FUNCTION forbid_delete();
CREATE TRIGGER notification_log_no_update BEFORE UPDATE ON notification_log FOR EACH ROW EXECUTE FUNCTION forbid_update();
CREATE TRIGGER payment_intents_no_delete BEFORE DELETE ON payment_intents FOR EACH ROW EXECUTE FUNCTION forbid_delete();
CREATE TRIGGER webhook_events_no_delete BEFORE DELETE ON webhook_events FOR EACH ROW EXECUTE FUNCTION forbid_delete();
CREATE TRIGGER webhook_events_no_update BEFORE UPDATE ON webhook_events FOR EACH ROW EXECUTE FUNCTION forbid_update();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['notification_log', 'payment_intents', 'webhook_events'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR SELECT USING (app_branch_visible(branch_id))', t || '_select', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR INSERT WITH CHECK (app_branch_visible(branch_id))', t || '_insert', t);
  END LOOP;
END $$;
CREATE POLICY payment_intents_update ON payment_intents FOR UPDATE
  USING (app_branch_visible(branch_id)) WITH CHECK (app_branch_visible(branch_id));

GRANT SELECT, INSERT ON notification_log, webhook_events TO redbelt_app;
GRANT SELECT, INSERT, UPDATE ON payment_intents TO redbelt_app;
