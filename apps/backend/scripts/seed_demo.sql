-- Demo clinic data for local/LAN testing.
-- Safe to re-run: existing patients, visits, and stock rows are skipped.
-- Prerequisite: at least one user exists (run `npm run setup` first).

BEGIN;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM users) THEN
        RAISE EXCEPTION 'No users found. Run npm run setup first to create the admin user.';
    END IF;
END $$;

-- Patients
INSERT INTO patients (
    english_name, khmer_name, date_of_birth, sex,
    address, phone_number, last_updated_by
)
SELECT seed.english_name, seed.khmer_name, seed.date_of_birth::date, seed.sex::sex_type,
       seed.address, seed.phone_number, (SELECT id FROM users WHERE is_active IS TRUE ORDER BY id LIMIT 1)
FROM (
    VALUES
        ('Sophea Chan',   'សុភា ចាន់',   '1985-03-14', 'F', 'Thma Koul, Poipet',        '+85510100001'),
        ('Vuthy Sorn',    'វុទ្ធី សូន',   '1979-08-22', 'M', 'Kbal Spean, Poipet',       '+85510100002'),
        ('Sareth Kim',    'សារ៉េត គីម',  '1992-12-05', 'M', 'O''Russey, Poipet',        '+85510100003'),
        ('Chenda Prak',   'ចិន្តា ប្រាក់', '2018-06-20', 'F', 'Boeung Tumpun, Poipet',    '+85510100004'),
        ('Rithy Keo',     'រីទី កែវ',    '1968-11-02', 'M', 'Phsar Kandal, Poipet',     '+85510100005'),
        ('Dara Long',     'ដារ៉ា លង',    '1990-01-11', 'M', 'Kouk Ballang, Mongkol Borey', '+85510100006'),
        ('Sreyneang Im',  'ស្រីណាង អ៊ីម', '1988-06-09', 'F', 'Prey Chhor, Mongkol Borey',  '+85510100007'),
        ('Piseth Mean',   'ពីសេធ មៀន',  '1995-05-17', 'M', 'Svay Dangkum, Sisophon',   '+85510100008'),
        ('Sokunthea Ty',  'សុខន្ធា ទី',  '1982-10-03', 'F', 'Phsar Ler, Sisophon',      '+85510100009')
) AS seed(english_name, khmer_name, date_of_birth, sex, address, phone_number)
WHERE NOT EXISTS (
    SELECT 1 FROM patients p WHERE p.phone_number = seed.phone_number
);

-- Today's visits (appear in the queue)
INSERT INTO visits (patient_id, queue_no, visit_date, last_updated_by)
SELECT p.id, seed.queue_no, CURRENT_DATE,
       (SELECT id FROM users WHERE is_active IS TRUE ORDER BY id LIMIT 1)
FROM (
    VALUES
        ('+85510100001', '1'),
        ('+85510100002', '2'),
        ('+85510100003', '3'),
        ('+85510100004', '4'),
        ('+85510100006', '5'),
        ('+85510100007', '6'),
        ('+85510100008', '7')
) AS seed(phone_number, queue_no)
JOIN patients p ON p.phone_number = seed.phone_number
WHERE NOT EXISTS (
    SELECT 1 FROM visits v
    WHERE v.patient_id = p.id AND v.visit_date = CURRENT_DATE
);

-- Prior visit for a returning patient (patient list, not today's queue)
INSERT INTO visits (patient_id, queue_no, visit_date, last_updated_by)
SELECT p.id, '12', CURRENT_DATE - 14,
       (SELECT id FROM users WHERE is_active IS TRUE ORDER BY id LIMIT 1)
FROM patients p
WHERE p.phone_number = '+85510100005'
  AND NOT EXISTS (
      SELECT 1 FROM visits v
      WHERE v.patient_id = p.id AND v.visit_date = CURRENT_DATE - 14
  );

-- Registration vitals + HEF for today's visits
INSERT INTO vitals (
    visit_id, height, weight, bmi, below_3rd_percentile,
    bp_systolic, bp_diastolic, temperature, notes, last_updated_by
)
SELECT v.id, seed.height, seed.weight, seed.bmi, seed.below_3rd,
       seed.sys, seed.dia, seed.temp, seed.notes,
       (SELECT id FROM users WHERE is_active IS TRUE ORDER BY id LIMIT 1)
FROM (
    VALUES
        ('+85510100001', 158, 54, 21.6, FALSE, 118, 74, 36.7, 'Routine screening'),
        ('+85510100002', 170, 72, 24.9, FALSE, 138, 88, 36.8, 'Elevated BP at registration'),
        ('+85510100003', 165, 61, 22.4, FALSE, 120, 78, 36.6, ''),
        ('+85510100004', 108, 14, 12.0, TRUE,  96,  60, 37.4, 'Child underweight — flag for consult'),
        ('+85510100006', 172, 68, 23.0, FALSE, 122, 80, 36.5, ''),
        ('+85510100007', 156, 58, 23.8, FALSE, 110, 70, 36.9, 'HEF card holder'),
        ('+85510100008', 168, 64, 22.7, FALSE, 118, 76, 36.6, '')
) AS seed(phone_number, height, weight, bmi, below_3rd, sys, dia, temp, notes)
JOIN patients p ON p.phone_number = seed.phone_number
JOIN visits v ON v.patient_id = p.id AND v.visit_date = CURRENT_DATE
WHERE NOT EXISTS (SELECT 1 FROM vitals vt WHERE vt.visit_id = v.id);

INSERT INTO hef (visit_id, know_of_hef, has_hef, notes, last_updated_by)
SELECT v.id, seed.know_of_hef, seed.has_hef, seed.notes,
       (SELECT id FROM users WHERE is_active IS TRUE ORDER BY id LIMIT 1)
FROM (
    VALUES
        ('+85510100001', TRUE,  FALSE, 'Aware but not enrolled'),
        ('+85510100002', FALSE, FALSE, ''),
        ('+85510100003', TRUE,  TRUE,  'Valid HEF card'),
        ('+85510100004', TRUE,  TRUE,  'Child covered under family HEF'),
        ('+85510100006', FALSE, FALSE, ''),
        ('+85510100007', TRUE,  TRUE,  'Has valid HEF card'),
        ('+85510100008', TRUE,  FALSE, '')
) AS seed(phone_number, know_of_hef, has_hef, notes)
JOIN patients p ON p.phone_number = seed.phone_number
JOIN visits v ON v.patient_id = p.id AND v.visit_date = CURRENT_DATE
WHERE NOT EXISTS (SELECT 1 FROM hef h WHERE h.visit_id = v.id);

-- Triage: visual acuity + presenting complaint + history
INSERT INTO visual_acuity (
    visit_id, left_with_pinhole, left_without_pinhole,
    right_with_pinhole, right_without_pinhole, notes, last_updated_by
)
SELECT v.id, '6/6', '6/12', '6/6', '6/9', 'Reduced acuity left eye without pinhole',
       (SELECT id FROM users WHERE is_active IS TRUE ORDER BY id LIMIT 1)
FROM patients p
JOIN visits v ON v.patient_id = p.id AND v.visit_date = CURRENT_DATE
WHERE p.phone_number = '+85510100001'
  AND NOT EXISTS (SELECT 1 FROM visual_acuity va WHERE va.visit_id = v.id);

INSERT INTO presenting_complaint (
    visit_id, history, red_flags, systems_review, drug_allergies, last_updated_by
)
SELECT v.id,
       'Blurred vision for 2 weeks, worse in the left eye.',
       'No sudden vision loss, no trauma.',
       'No fever, no headache.',
       'None known',
       (SELECT id FROM users WHERE is_active IS TRUE ORDER BY id LIMIT 1)
FROM patients p
JOIN visits v ON v.patient_id = p.id AND v.visit_date = CURRENT_DATE
WHERE p.phone_number = '+85510100001'
  AND NOT EXISTS (SELECT 1 FROM presenting_complaint pc WHERE pc.visit_id = v.id);

INSERT INTO history (
    visit_id, past, drug_and_treatment, family, social, systems_review, last_updated_by
)
SELECT v.id,
       'Hypertension diagnosed 2022.',
       'Amlodipine 5mg daily.',
       'Mother has diabetes.',
       'Farmer, smokes occasionally.',
       'Otherwise well.',
       (SELECT id FROM users WHERE is_active IS TRUE ORDER BY id LIMIT 1)
FROM patients p
JOIN visits v ON v.patient_id = p.id AND v.visit_date = CURRENT_DATE
WHERE p.phone_number = '+85510100001'
  AND NOT EXISTS (SELECT 1 FROM history h WHERE h.visit_id = v.id);

-- SEVA follow-up for the same patient
INSERT INTO seva (
    visit_id, left_with_pinhole_new, left_without_pinhole_new,
    right_with_pinhole_new, right_without_pinhole_new,
    diagnosis, date_of_referral, notes, last_updated_by
)
SELECT v.id, '6/6', '6/9', '6/6', '6/6', 'Refractive error — left eye', CURRENT_DATE,
       'Advised spectacle referral.',
       (SELECT id FROM users WHERE is_active IS TRUE ORDER BY id LIMIT 1)
FROM patients p
JOIN visits v ON v.patient_id = p.id AND v.visit_date = CURRENT_DATE
WHERE p.phone_number = '+85510100001'
  AND NOT EXISTS (SELECT 1 FROM seva s WHERE s.visit_id = v.id);

-- Physiotherapy + pain points
INSERT INTO physiotherapy (visit_id, notes, last_updated_by)
SELECT v.id, 'Lower back pain after lifting. Given stretching advice.',
       (SELECT id FROM users WHERE is_active IS TRUE ORDER BY id LIMIT 1)
FROM patients p
JOIN visits v ON v.patient_id = p.id AND v.visit_date = CURRENT_DATE
WHERE p.phone_number = '+85510100002'
  AND NOT EXISTS (SELECT 1 FROM physiotherapy pt WHERE pt.visit_id = v.id);

INSERT INTO painpoints (physiotherapy_id, x_coord, y_coord, last_updated_by)
SELECT pt.id, seed.x_coord, seed.y_coord,
       (SELECT id FROM users WHERE is_active IS TRUE ORDER BY id LIMIT 1)
FROM (
    VALUES (48.0::real, 62.0::real), (52.0::real, 64.0::real)
) AS seed(x_coord, y_coord)
JOIN patients p ON p.phone_number = '+85510100002'
JOIN visits v ON v.patient_id = p.id AND v.visit_date = CURRENT_DATE
JOIN physiotherapy pt ON pt.visit_id = v.id
WHERE NOT EXISTS (
    SELECT 1 FROM painpoints pp
    WHERE pp.physiotherapy_id = pt.id
      AND pp.x_coord = seed.x_coord
      AND pp.y_coord = seed.y_coord
);

-- Consult + referral
INSERT INTO consultation (visit_id, notes, prescription, require_referral, last_updated_by)
SELECT v.id,
       'Suspected gastritis. Trial of omeprazole. Refer if no improvement.',
       'Omeprazole 20mg once daily x 14 days',
       TRUE,
       (SELECT id FROM users WHERE is_active IS TRUE ORDER BY id LIMIT 1)
FROM patients p
JOIN visits v ON v.patient_id = p.id AND v.visit_date = CURRENT_DATE
WHERE p.phone_number = '+85510100003'
  AND NOT EXISTS (SELECT 1 FROM consultation c WHERE c.visit_id = v.id);

INSERT INTO referral (
    visit_id, referral_date, referral_type, illness, duration, reason, last_updated_by
)
SELECT v.id, CURRENT_DATE, 'Hospital', 'Gastritis', '3 weeks',
       'Persistent epigastric pain; needs further investigation.',
       (SELECT id FROM users WHERE is_active IS TRUE ORDER BY id LIMIT 1)
FROM patients p
JOIN visits v ON v.patient_id = p.id AND v.visit_date = CURRENT_DATE
WHERE p.phone_number = '+85510100003'
  AND NOT EXISTS (SELECT 1 FROM referral r WHERE r.visit_id = v.id);

-- Pharmacy stock (mix of healthy / low / out of stock)
DO $$
DECLARE
    updater_id int;
BEGIN
    SELECT id INTO updater_id FROM users WHERE is_active IS TRUE ORDER BY id LIMIT 1;
    INSERT INTO pharmacy (drug_name, stock_count, last_updated_by)
    SELECT seed.drug_name, seed.stock_count, updater_id
    FROM (
        VALUES
            ('Paracetamol 500mg', 120),
            ('Amoxicillin 250mg', 45),
            ('Ibuprofen 400mg', 15),
            ('Oral Rehydration Salts', 80),
            ('Albendazole 400mg', 25),
            ('Metronidazole 250mg', 8),
            ('Zinc sulfate 20mg', 60),
            ('Vitamin A 200,000 IU', 0),
            ('Cetirizine 10mg', 40)
    ) AS seed(drug_name, stock_count)
    ON CONFLICT (drug_name) DO NOTHING;
END $$;

-- Consult for the patient now waiting at Pharmacy
INSERT INTO consultation (visit_id, notes, prescription, condition_categories, last_updated_by)
SELECT v.id,
       'Productive cough and sore throat for 5 days, low-grade fever. Chest clear.',
       'Amoxicillin 250mg, Paracetamol 500mg',
       ARRAY[]::text[],
       (SELECT id FROM users WHERE is_active IS TRUE ORDER BY id LIMIT 1)
FROM patients p
JOIN visits v ON v.patient_id = p.id AND v.visit_date = CURRENT_DATE
WHERE p.phone_number = '+85510100007'
  AND NOT EXISTS (SELECT 1 FROM consultation c WHERE c.visit_id = v.id);

-- Station routes for today's visits, so the queues look like a clinic in progress: patients
-- spread across Triage, Dental, Consult, Physiotherapy, the partner NGO and Pharmacy, and one
-- visit already discharged. A visit with no stations would show as "All done" without having
-- been anywhere. Only seeded visits with no stations yet are routed, so re-running also routes
-- visits seeded by an older version of this file. Times are minutes before now.
CREATE TEMP TABLE demo_routes (
    phone_number text, station text, position int, entered_ago int, completed_ago int
) ON COMMIT DROP;
INSERT INTO demo_routes VALUES
    -- Sophea: triage done, at the partner NGO (its form is filled in)
    ('+85510100001', 'triage',        1, 95,  75),
    ('+85510100001', 'seva',          2, 75,  NULL),
    -- Vuthy: triage and consult done, at Physiotherapy
    ('+85510100002', 'triage',        1, 105, 90),
    ('+85510100002', 'consultation',  2, 90,  60),
    ('+85510100002', 'physiotherapy', 3, 60,  NULL),
    -- Sareth: triage and dental done, at Consult (notes saved)
    ('+85510100003', 'triage',        1, 85,  70),
    ('+85510100003', 'dental',        2, 70,  45),
    ('+85510100003', 'consultation',  3, 45,  NULL),
    -- Chenda (child): waiting at Triage, then Dental and Consult
    ('+85510100004', 'triage',        1, 30,  NULL),
    ('+85510100004', 'dental',        2, NULL, NULL),
    ('+85510100004', 'consultation',  3, NULL, NULL),
    -- Dara: triage done, at Dental, then Consult
    ('+85510100006', 'triage',        1, 55,  40),
    ('+85510100006', 'dental',        2, 40,  NULL),
    ('+85510100006', 'consultation',  3, NULL, NULL),
    -- Sreyneang: triage and consult done, at Pharmacy with prescriptions to dispense
    ('+85510100007', 'triage',        1, 115, 100),
    ('+85510100007', 'consultation',  2, 100, 75),
    ('+85510100007', 'pharmacy',      3, 75,  NULL),
    -- Piseth: triage and consult done, then discharged
    ('+85510100008', 'triage',        1, 125, 110),
    ('+85510100008', 'consultation',  2, 110, 95);

CREATE TEMP TABLE demo_unrouted ON COMMIT DROP AS
SELECT v.id AS visit_id, p.phone_number
FROM patients p
JOIN visits v ON v.patient_id = p.id AND v.visit_date = CURRENT_DATE
WHERE p.phone_number IN (SELECT phone_number FROM demo_routes)
  AND NOT EXISTS (SELECT 1 FROM visit_stations s WHERE s.visit_id = v.id);

-- Registered before they reached their first station.
UPDATE visits v
SET created_at = LEAST(v.created_at, NOW() - make_interval(mins => r.first_entered + 5))
FROM (
    SELECT u.visit_id, MAX(d.entered_ago) AS first_entered
    FROM demo_unrouted u JOIN demo_routes d ON d.phone_number = u.phone_number
    GROUP BY u.visit_id
) r
WHERE v.id = r.visit_id;

INSERT INTO visit_stations (visit_id, station, position, entered_at, completed_at, last_updated_by)
SELECT u.visit_id, d.station, d.position,
       NOW() - make_interval(mins => d.entered_ago),
       NOW() - make_interval(mins => d.completed_ago),
       (SELECT id FROM users WHERE is_active IS TRUE ORDER BY id LIMIT 1)
FROM demo_unrouted u
JOIN demo_routes d ON d.phone_number = u.phone_number;

UPDATE visits v
SET completed_at = NOW() - make_interval(mins => 90), last_updated_at = NOW()
FROM demo_unrouted u
WHERE v.id = u.visit_id AND u.phone_number = '+85510100008' AND v.completed_at IS NULL;

-- Sreyneang's prescriptions, waiting at Pharmacy (their stock shows as reserved)
INSERT INTO prescriptions (visit_id, drug_id, drug_name, quantity, instructions, prescribed_by, prescribed_at, last_updated_by)
SELECT v.id, ph.id, ph.drug_name, seed.quantity, seed.instructions,
       (SELECT id FROM users WHERE is_active IS TRUE ORDER BY id LIMIT 1),
       NOW() - make_interval(mins => 76),
       (SELECT id FROM users WHERE is_active IS TRUE ORDER BY id LIMIT 1)
FROM (
    VALUES
        ('Amoxicillin 250mg', 21, '1 capsule 3 times a day for 7 days'),
        ('Paracetamol 500mg', 12, '1-2 tablets up to 4 times a day for fever or pain')
) AS seed(drug_name, quantity, instructions)
JOIN pharmacy ph ON ph.drug_name = seed.drug_name
JOIN patients p ON p.phone_number = '+85510100007'
JOIN visits v ON v.patient_id = p.id AND v.visit_date = CURRENT_DATE
WHERE NOT EXISTS (SELECT 1 FROM prescriptions x WHERE x.visit_id = v.id);

COMMIT;
