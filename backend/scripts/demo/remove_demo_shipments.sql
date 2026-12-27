-- =============================================================================
-- FOR REVIEW: removes the records added by insert_demo_shipments.sql
-- =============================================================================
-- Deletes only the 5 demo shipments, the demo supplier, and the system_events
-- that background jobs generated about those shipments. Audit logs are kept.
--
-- SAFE BY DEFAULT: this file ends in ROLLBACK, so running it as is deletes
-- nothing. To remove the rows, change the final ROLLBACK to COMMIT.
--
-- Run the whole file at once. Run it again about an hour later: a background
-- job that was already running may add a late event. Re-running is harmless.
-- =============================================================================

BEGIN;

SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '5s';

DO $demo$
DECLARE
    v_supplier_id  constant uuid := 'de300000-0000-4000-8000-000000000001';
    v_shipment_ids constant uuid[] := ARRAY[
        'de300000-0000-4000-8000-000000000011',
        'de300000-0000-4000-8000-000000000012',
        'de300000-0000-4000-8000-000000000013',
        'de300000-0000-4000-8000-000000000014',
        'de300000-0000-4000-8000-000000000015'
    ]::uuid[];
    v_shipments integer;
    v_suppliers integer;
    v_events    integer;
BEGIN
    -- Guard 1: every row with a demo ID must still carry its demo label.
    IF EXISTS (
        SELECT 1 FROM public.shipments
        WHERE id = ANY (v_shipment_ids) AND shipment_number NOT LIKE 'DEMO-SHP-%'
    ) OR EXISTS (
        SELECT 1 FROM public.suppliers
        WHERE id = v_supplier_id AND name NOT LIKE '[DEMO]%'
    ) THEN
        RAISE EXCEPTION 'Stopped: a demo ID no longer has a demo label. Check it by hand.';
    END IF;

    -- Guard 2: nothing else may have been linked to the demo supplier.
    IF EXISTS (
        SELECT 1 FROM public.products WHERE supplier_id = v_supplier_id
    ) OR EXISTS (
        SELECT 1 FROM public.shipments
        WHERE supplier_id = v_supplier_id AND id <> ALL (v_shipment_ids)
    ) THEN
        RAISE EXCEPTION 'Stopped: other records use the demo supplier. Resolve them first.';
    END IF;

    DELETE FROM public.system_events
    WHERE source = 'shipment_monitor'
      AND payload ->> 'shipment_id' = ANY (v_shipment_ids::text[]);
    GET DIAGNOSTICS v_events = ROW_COUNT;

    DELETE FROM public.shipments
    WHERE id = ANY (v_shipment_ids) AND shipment_number LIKE 'DEMO-SHP-%';
    GET DIAGNOSTICS v_shipments = ROW_COUNT;

    DELETE FROM public.suppliers
    WHERE id = v_supplier_id AND name LIKE '[DEMO]%';
    GET DIAGNOSTICS v_suppliers = ROW_COUNT;

    -- First run: 5 shipments and 1 supplier. Later runs: 0 and 0.
    RAISE NOTICE 'Matched % shipments, % supplier, % generated events',
        v_shipments, v_suppliers, v_events;
END
$demo$;

-- Review: both counts must be 0.
SELECT (SELECT count(*) FROM public.shipments
        WHERE shipment_number LIKE 'DEMO-%') AS demo_shipments_left,
       (SELECT count(*) FROM public.suppliers
        WHERE name LIKE '[DEMO]%') AS demo_suppliers_left;

-- Nothing is deleted while this says ROLLBACK. Change to COMMIT only once approved.
ROLLBACK;
