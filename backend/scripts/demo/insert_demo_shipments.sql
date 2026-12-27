-- =============================================================================
-- FOR REVIEW: temporary, fictional demonstration shipments for PharmaChain
-- =============================================================================
-- Adds 6 rows: 1 supplier and 5 shipments. Changes no existing row.
-- Undo with: remove_demo_shipments.sql
--
-- SAFE BY DEFAULT: this file ends in ROLLBACK, so running it as is saves
-- nothing. To keep the rows, change the final ROLLBACK to COMMIT.
--
-- Before running:
--   1. Confirm the Neon branch and database in the Neon console.
--   2. Create a Neon branch or snapshot to restore from.
--   3. Use an account with write access; a read-only account cannot run it.
--   4. Run the whole file at once, never one statement at a time.
-- =============================================================================

BEGIN;

SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '5s';

DO $demo$
DECLARE
    v_product_id  uuid;
    v_matches     integer;
    v_inserted    integer;
    v_supplier_id constant uuid := 'de300000-0000-4000-8000-000000000001';
    v_now         constant timestamp := now() AT TIME ZONE 'utc';
BEGIN
    -- Guard 1: exactly one Influenza product with the expected SKU and name.
    SELECT count(*) INTO v_matches
    FROM public.products
    WHERE sku = 'VAC-AZ-014' AND name = 'Influenza Quadrivalent';

    IF v_matches <> 1 THEN
        RAISE EXCEPTION 'Stopped: expected 1 Influenza Quadrivalent product, found %', v_matches;
    END IF;

    SELECT id INTO STRICT v_product_id
    FROM public.products
    WHERE sku = 'VAC-AZ-014' AND name = 'Influenza Quadrivalent';

    -- Guard 2: no demo records already present.
    IF EXISTS (
        SELECT 1 FROM public.shipments
        WHERE shipment_number LIKE 'DEMO-%' OR id::text LIKE 'de300000-%'
    ) OR EXISTS (
        SELECT 1 FROM public.suppliers
        WHERE name LIKE '[DEMO]%' OR id::text LIKE 'de300000-%'
    ) THEN
        RAISE EXCEPTION 'Stopped: demo records already exist. Remove them first.';
    END IF;

    -- A fictional supplier, so no real company is shown as unreliable.
    INSERT INTO public.suppliers (
        id, name, country, contact_person, email, phone,
        lead_time_days, reliability_score
    ) VALUES (
        v_supplier_id, '[DEMO] Fictional Vaccine Supplier', 'N/A',
        'Demo record', 'demo@example.invalid', 'N/A', 14, 0.72
    );

    GET DIAGNOSTICS v_inserted = ROW_COUNT;
    IF v_inserted <> 1 THEN
        RAISE EXCEPTION 'Stopped: expected 1 supplier, inserted %', v_inserted;
    END IF;

    -- Type and status spellings must match exactly what the app counts:
    -- 'INBOUND', 'OUTBOUND', 'Delayed', 'In Transit'. Never use 'INCOMING':
    -- it changes AI procurement decisions for every product.
    INSERT INTO public.shipments (
        id, shipment_number, shipment_type, product_id, supplier_id,
        quantity, status, expected_arrival, actual_arrival
    )
    SELECT d.id, d.shipment_number, d.shipment_type, v_product_id, v_supplier_id,
           d.quantity, d.status, v_now + d.arrival_offset, NULL
    FROM (VALUES
        ('de300000-0000-4000-8000-000000000011'::uuid, 'DEMO-SHP-001', 'INBOUND',  400, 'In Transit', interval '7 days'),
        ('de300000-0000-4000-8000-000000000012'::uuid, 'DEMO-SHP-002', 'INBOUND',  300, 'In Transit', interval '14 days'),
        ('de300000-0000-4000-8000-000000000013'::uuid, 'DEMO-SHP-003', 'INBOUND',  500, 'Delayed',    interval '-4 days'),
        ('de300000-0000-4000-8000-000000000014'::uuid, 'DEMO-SHP-004', 'INBOUND',  250, 'Delayed',    interval '-2 days'),
        ('de300000-0000-4000-8000-000000000015'::uuid, 'DEMO-SHP-005', 'OUTBOUND', 120, 'In Transit', interval '3 days')
    ) AS d (id, shipment_number, shipment_type, quantity, status, arrival_offset);

    GET DIAGNOSTICS v_inserted = ROW_COUNT;
    IF v_inserted <> 5 THEN
        RAISE EXCEPTION 'Stopped: expected 5 shipments, inserted %', v_inserted;
    END IF;
END
$demo$;

-- Review 1: the five demo rows.
SELECT s.shipment_number, s.shipment_type, s.status, s.quantity,
       s.expected_arrival, p.name AS product, sup.name AS supplier
FROM public.shipments AS s
JOIN public.products AS p ON p.id = s.product_id
JOIN public.suppliers AS sup ON sup.id = s.supplier_id
WHERE s.shipment_number LIKE 'DEMO-SHP-%'
ORDER BY s.shipment_number;

-- Review 2: what the dashboard and Copilot will count.
-- Expected if the table was empty before: total 5, inbound 4, outbound 1, delayed 2.
SELECT count(*) AS total,
       count(*) FILTER (WHERE shipment_type = 'INBOUND') AS inbound,
       count(*) FILTER (WHERE shipment_type = 'OUTBOUND') AS outbound,
       count(*) FILTER (WHERE status = 'Delayed') AS delayed
FROM public.shipments;

-- Nothing is saved while this says ROLLBACK. Change to COMMIT only once approved.
ROLLBACK;
