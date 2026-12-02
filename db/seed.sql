-- Campus Pulse seed data. Report times are relative to the moment the seed runs,
-- so re-run `npm run db:setup` right before a demo.
--
-- Demo accounts
--   admin@campuspulse.test / Admin123!     (administrator)
--   sara@campuspulse.test  / Student123!   (regular user)  also omar@, lina@, karim@

INSERT INTO users (id, name, email, password_hash, role, email_verified) VALUES
 (1, 'Admin',  'admin@campuspulse.test', '$2b$12$KBiwVotDF3SmFWv.eQ5/Zeuk7ONr.aTUotA9iTufj9WBd5IZB/Z/.', 'admin', 1),
 (2, 'Sara',   'sara@campuspulse.test',  '$2b$12$3O0imgH63PvpaFIyoF77hORaAAnEDRPBcXGKFD6.cisvsQioYc3wu', 'user', 1),
 (3, 'Omar',   'omar@campuspulse.test',  '$2b$12$3O0imgH63PvpaFIyoF77hORaAAnEDRPBcXGKFD6.cisvsQioYc3wu', 'user', 1),
 (4, 'Lina',   'lina@campuspulse.test',  '$2b$12$3O0imgH63PvpaFIyoF77hORaAAnEDRPBcXGKFD6.cisvsQioYc3wu', 'user', 1),
 (5, 'Karim',  'karim@campuspulse.test', '$2b$12$3O0imgH63PvpaFIyoF77hORaAAnEDRPBcXGKFD6.cisvsQioYc3wu', 'user', 1);

INSERT INTO resources (id, name, category, building, description, capacity, features, is_active) VALUES
 (1,  'Jafet Main Reading Room',        'study_area',   'Jafet Library',  'Large reading hall on the main floor with long shared tables.', 220, 'outlets,natural_light', 1),
 (2,  'Jafet Silent Floor',             'study_area',   'Jafet Library',  'Top floor reserved for silent individual study.', 90, 'silent_zone,outlets', 1),
 (3,  'Nicely Study Lounge',            'study_area',   'Nicely Hall',    'Casual lounge with sofas and bookable group tables.', 60, 'group_rooms,outlets', 1),
 (4,  'Bechtel Engineering Study Hall', 'study_area',   'Bechtel',        'Engineering students'' study hall with whiteboards.', 120, 'outlets,group_rooms', 1),
 (5,  'West Hall Commons',              'study_area',   'West Hall',      'Open commons next to student activities offices.', 80, 'group_rooms,natural_light', 1),
 (6,  'OSB Student Lounge',             'study_area',   'OSB',            'Bright lounge on the OSB ground floor.', 70, 'outlets,group_rooms,natural_light', 1),
 (7,  'Bechtel Lab 301',                'computer_lab', 'Bechtel',        'Windows lab with CAD software and GPU machines.', 40, 'windows,gpu,scanner', 1),
 (8,  'Nicely Mac Lab',                 'computer_lab', 'Nicely Hall',    'iMac lab with design and media software.', 30, 'mac,scanner', 1),
 (9,  'Jafet Computer Lab',             'computer_lab', 'Jafet Library',  'General-purpose lab inside the library.', 50, 'windows,scanner', 1),
 (10, 'OSB Trading Lab',                'computer_lab', 'OSB',            'Finance lab with market data terminals.', 35, 'windows', 1),
 (11, 'Jafet Ground Floor Printer',     'printer',      'Jafet Library',  'High-volume printer near the entrance.', NULL, 'color,duplex,scan', 1),
 (12, 'Bechtel Printer',                'printer',      'Bechtel',        'Black-and-white printer outside Lab 301.', NULL, 'duplex', 1),
 (13, 'Nicely Printer',                 'printer',      'Nicely Hall',    'Color printer on the second floor.', NULL, 'color,duplex', 1),
 (14, 'West Hall Printer',              'printer',      'West Hall',      'Printer and scanner by the main stairs.', NULL, 'duplex,scan', 1),
 (15, 'West Hall Cafeteria',            'cafeteria',    'West Hall',      'Main cafeteria with hot meals and a salad bar.', 200, 'vegetarian,coffee', 1),
 (16, 'Hostler Center Café',            'cafeteria',    'Hostler Center', 'Café by the sports complex with outdoor tables.', 120, 'coffee,outdoor_seating', 1),
 (17, 'OSB Coffee Corner',              'cafeteria',    'OSB',            'Small coffee kiosk with pastries.', 40, 'coffee', 1),
 (18, 'Bechtel Snack Bar',              'cafeteria',    'Bechtel',        'Closed for renovation this semester.', 30, '', 0);

-- created_at is relative to now (UTC)
INSERT INTO reports (id, user_id, resource_id, condition_code, comment, created_at) VALUES
 (1,  2, 1,  'quiet',         'Plenty of free seats near the windows.', UTC_TIMESTAMP() - INTERVAL 5 MINUTE),
 (2,  3, 1,  'crowded',       'Midterm rush, hard to find a seat.',     UTC_TIMESTAMP() - INTERVAL 80 MINUTE),
 (3,  4, 2,  'quiet',         NULL,                                     UTC_TIMESTAMP() - INTERVAL 12 MINUTE),
 (4,  5, 2,  'quiet',         NULL,                                     UTC_TIMESTAMP() - INTERVAL 40 MINUTE),
 (5,  3, 3,  'crowded',       'A club meeting took over the tables.',   UTC_TIMESTAMP() - INTERVAL 15 MINUTE),
 (6,  2, 3,  'moderate',      NULL,                                     UTC_TIMESTAMP() - INTERVAL 50 MINUTE),
 (7,  4, 4,  'crowded',       'Packed before the 2pm exam.',            UTC_TIMESTAMP() - INTERVAL 121 MINUTE),
 (8,  5, 6,  'moderate',      NULL,                                     UTC_TIMESTAMP() - INTERVAL 25 MINUTE),
 (9,  2, 7,  'few_free',      NULL,                                     UTC_TIMESTAMP() - INTERVAL 20 MINUTE),
 (10, 3, 7,  'full',          'Lab session in progress.',               UTC_TIMESTAMP() - INTERVAL 30 MINUTE),
 (11, 4, 8,  'many_free',     NULL,                                     UTC_TIMESTAMP() - INTERVAL 8 MINUTE),
 (12, 5, 10, 'full',          NULL,                                     UTC_TIMESTAMP() - INTERVAL 130 MINUTE),
 (13, 3, 11, 'working',       'Printed 20 pages, no issues.',           UTC_TIMESTAMP() - INTERVAL 6 MINUTE),
 (14, 4, 12, 'out_of_order',  'Paper jam, error light on.',             UTC_TIMESTAMP() - INTERVAL 35 MINUTE),
 (15, 2, 12, 'working',       NULL,                                     UTC_TIMESTAMP() - INTERVAL 90 MINUTE),
 (16, 5, 13, 'low_supplies',  'Toner running low, prints are faded.',   UTC_TIMESTAMP() - INTERVAL 45 MINUTE),
 (17, 2, 15, 'long_wait',     'Line out the door at lunch.',            UTC_TIMESTAMP() - INTERVAL 10 MINUTE),
 (18, 3, 15, 'long_wait',     NULL,                                     UTC_TIMESTAMP() - INTERVAL 18 MINUTE),
 (19, 4, 16, 'short_wait',    NULL,                                     UTC_TIMESTAMP() - INTERVAL 22 MINUTE),
 (20, 5, 17, 'moderate_wait', NULL,                                     UTC_TIMESTAMP() - INTERVAL 55 MINUTE);

INSERT INTO votes (report_id, user_id, vote) VALUES
 (1,  4, 'confirm'),
 (1,  5, 'confirm'),
 (2,  4, 'dispute'),
 (14, 3, 'confirm'),
 (14, 5, 'confirm'),
 (15, 3, 'dispute'),
 (17, 4, 'confirm');
