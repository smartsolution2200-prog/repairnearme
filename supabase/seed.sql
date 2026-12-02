-- RepairNearMe seed: the real catalogue from spec section 11 only.
-- No demo partners, users, prices or reviews. Device models are not seeded:
-- they are added by admins once verified.

insert into public.device_types (slug, name_da, name_en, sort_order) values
  ('smartphone',        'Smartphones',        'Smartphones',       10),
  ('tablet',            'Tablets',            'Tablets',           20),
  ('ipad',              'iPads',              'iPads',             30),
  ('smartwatch',        'Smartwatches',       'Smartwatches',      40),
  ('laptop',            'Bærbare computere',  'Laptops',           50),
  ('other-electronics', 'Anden elektronik',   'Other electronics', 60)
on conflict (slug) do nothing;

insert into public.brands (slug, name_da, name_en, sort_order) values
  ('apple',    'Apple / iPhone', 'Apple / iPhone', 10),
  ('samsung',  'Samsung',        'Samsung',        20),
  ('huawei',   'Huawei',         'Huawei',         30),
  ('xiaomi',   'Xiaomi',         'Xiaomi',         40),
  ('oppo',     'Oppo',           'Oppo',           50),
  ('oneplus',  'OnePlus',        'OnePlus',        60),
  ('google',   'Google Pixel',   'Google Pixel',   70),
  ('motorola', 'Motorola',       'Motorola',       80),
  ('nokia',    'Nokia',          'Nokia',          90),
  ('other',    'Andre mærker',   'Other brands',  100)
on conflict (slug) do nothing;

insert into public.service_categories (slug, name_da, name_en, sort_order) values
  ('screen-replacement',       'Skærmudskiftning',               'Screen replacement',        10),
  ('battery-replacement',      'Batteriudskiftning',             'Battery replacement',       20),
  ('charging-port',            'Ladestik',                       'Charging port',             30),
  ('camera',                   'Kamera',                         'Camera',                    40),
  ('speaker',                  'Højttaler',                      'Speaker',                   50),
  ('microphone',               'Mikrofon',                       'Microphone',                60),
  ('back-glass',               'Bagglas',                        'Back glass',                70),
  ('water-damage-inspection',  'Undersøgelse af vandskade',      'Water damage inspection',   80),
  ('software-troubleshooting', 'Softwarefejlfinding',            'Software troubleshooting',  90),
  ('data-recovery-enquiry',    'Forespørgsel om datagendannelse', 'Data recovery enquiries', 100),
  ('other-hardware-repair',    'Andre hardwarereparationer',     'Other hardware repairs',   110)
on conflict (slug) do nothing;
