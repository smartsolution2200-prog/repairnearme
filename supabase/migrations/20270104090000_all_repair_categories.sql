-- =============================================================================
-- RepairNearMe: all repair categories (owner request 2026-12-25)
--
-- The marketplace grows from electronics to every kind of repair:
--
-- * main_categories: 20 main categories. service_categories stays the list of
--   repairs people pick, now with a main category. Everything that existed
--   before (and anything added without one) belongs to Electronics, with its
--   prices, bookings and slugs unchanged.
-- * service_categories.device_repair: the repairs used by the per-model price
--   lists and the device booking flow. Only the old electronics repairs.
-- * service_categories.authorisation: work that needs an authorisation in
--   Denmark (el, vvs, kloak, koel). Admins can change it.
-- * Repair requests (repair_tasks) get answers that depend on the category, a
--   budget range, city, urgency, a preferred date, where the work can be done,
--   more photos and short videos, and a position (the postcode area).
-- * Matching: a professional sees an open request only when they offer that
--   repair, work the way the customer wants, and cover the area. Before this,
--   every approved shop saw every request.
-- * partner_authorisations: the professional enters the number, an admin checks
--   it. Without it they cannot send offers on work that needs it.
-- * E-mail addresses for notices are given to the server only (service role).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Main categories
-- ---------------------------------------------------------------------------
create table public.main_categories (
  id             uuid primary key default gen_random_uuid(),
  slug           text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name_da        text not null check (char_length(name_da) between 1 and 120),
  name_en        text not null check (char_length(name_en) between 1 and 120),
  description_da text not null default '' check (char_length(description_da) <= 300),
  description_en text not null default '' check (char_length(description_en) <= 300),
  icon           text not null default 'wrench' check (icon ~ '^[a-zA-Z]{1,30}$'),
  -- Which questions the request form asks.
  form_kind      text not null default 'item' check (form_kind in ('device', 'vehicle', 'appliance', 'property', 'item')),
  sort_order     integer not null default 0,
  -- Search words for the whole trade ("plumber"), Danish and English, separated by commas.
  keywords       text not null default '' check (char_length(keywords) <= 500),
  active         boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create trigger main_categories_set_updated_at before update on public.main_categories
  for each row execute function private.set_updated_at();
alter table public.main_categories enable row level security;
create policy main_categories_select on public.main_categories
  for select to anon, authenticated using (active or (select private.is_admin()));
create policy main_categories_admin_write on public.main_categories
  for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
grant select on public.main_categories to anon, authenticated;
grant insert, update, delete on public.main_categories to authenticated;

insert into public.main_categories (id, slug, icon, form_kind, sort_order, name_da, name_en, description_da, description_en) values
  ('e1ec0000-0000-4000-8000-000000000001', 'electronics', 'phone', 'device', 10, 'Elektronik og mobil', 'Electronics & Mobile Repair',
   'Mobil, tablet, computer, spillekonsol, tv og lyd.', 'Phones, tablets, computers, game consoles, TV and audio.');
insert into public.main_categories (slug, icon, form_kind, sort_order, name_da, name_en, description_da, description_en) values
  ('plumbing', 'tap', 'property', 20, 'VVS og vand', 'Plumbing & Water', 'Utætheder, stoppede afløb, toiletter, haner og rør.', 'Leaks, blocked drains, toilets, taps and pipes.'),
  ('electrical', 'bolt', 'property', 30, 'El-arbejde', 'Electrical Services', 'Stikkontakter, lys, eltavle, fejlfinding og ladestander.', 'Sockets, lighting, fuse boards, fault finding and EV chargers.'),
  ('appliances', 'washer', 'appliance', 40, 'Hvidevarer', 'Home Appliances', 'Vaskemaskine, tørretumbler, opvasker, køleskab og ovn.', 'Washing machines, dryers, dishwashers, fridges and ovens.'),
  ('cars', 'car', 'vehicle', 50, 'Bil og auto', 'Cars & Automotive', 'Service, bremser, dæk, motor, batteri og karrosseri.', 'Service, brakes, tyres, engine, battery and bodywork.'),
  ('carpentry', 'saw', 'property', 60, 'Tømrer og snedker', 'Carpentry & Woodwork', 'Døre, gulve, trapper, køkken og terrasse.', 'Doors, floors, stairs, kitchens and terraces.'),
  ('painting', 'roller', 'property', 70, 'Maler og indretning', 'Painting & Decorating', 'Maling inde og ude, tapet og spartling.', 'Painting indoors and outdoors, wallpaper and filling.'),
  ('masonry', 'bricks', 'property', 80, 'Byggeri og murer', 'Construction & Masonry', 'Murværk, fliser, beton, puds og fugt.', 'Brickwork, tiles, concrete, plaster and damp.'),
  ('locksmith', 'lock', 'property', 90, 'Låsesmed og sikkerhed', 'Locksmith & Security', 'Låst ude, omstilling, nye låse, alarm og kamera.', 'Locked out, lock changes, new locks, alarms and cameras.'),
  ('furniture', 'sofa', 'item', 100, 'Møbelreparation', 'Furniture Repair', 'Polstring, stole, borde, sofaer og træoverflader.', 'Upholstery, chairs, tables, sofas and wood surfaces.'),
  ('bicycles', 'bike', 'item', 110, 'Cykel og elcykel', 'Bicycle & E-bike Repair', 'Punktering, bremser, gear, motor og batteri.', 'Punctures, brakes, gears, motor and battery.'),
  ('roofing', 'roof', 'property', 120, 'Tag og tagrender', 'Roofing & Gutter', 'Utæt tag, tagsten, fladt tag, tagrender og ovenlys.', 'Roof leaks, tiles, flat roofs, gutters and skylights.'),
  ('garden', 'leaf', 'property', 130, 'Have og udendørs', 'Garden & Outdoor', 'Hegn, belægning, hæk og træer, maskiner og skure.', 'Fences, paving, hedges and trees, machines and sheds.'),
  ('heating', 'flame', 'property', 140, 'Varme og ventilation', 'Heating & Ventilation', 'Radiator, kedel, varmepumpe, fjernvarme og ventilation.', 'Radiators, boilers, heat pumps, district heating and ventilation.'),
  ('clothing', 'shirt', 'item', 150, 'Tøj, sko og andet', 'Clothing, Shoes & Other Repairs', 'Skrædder, lynlås, sko, tasker, smykker og ure.', 'Tailoring, zips, shoes, bags, jewellery and watches.'),
  ('cleaning', 'sparkle', 'property', 160, 'Rengøring og skadeservice', 'Cleaning & Restoration', 'Hovedrengøring, tæpper, vandskade, skimmel og graffiti.', 'Deep cleaning, carpets, water damage, mould and graffiti.'),
  ('glass', 'window', 'property', 170, 'Glas og vinduer', 'Glass & Window Repair', 'Knust rude, termorude, vinduesramme og spejle.', 'Broken panes, double glazing, window frames and mirrors.'),
  ('garage-doors', 'garage', 'property', 180, 'Garageporte og automatiske døre', 'Garage Doors & Automatic Doors', 'Garageport, motor, fjernbetjening, fjedre og låger.', 'Garage doors, motors, remotes, springs and gates.'),
  ('solar', 'sun', 'property', 190, 'Solceller og grøn energi', 'Solar Panels & Renewable Energy', 'Fejlfinding, inverter, husbatteri og rens af paneler.', 'Fault finding, inverters, home batteries and panel cleaning.'),
  ('other', 'wrench', 'item', 200, 'Andre reparationer', 'Other Repairs', 'Alt det, der ikke passer ind et andet sted.', 'Anything that does not fit anywhere else.');
update public.main_categories m set keywords = k.words from (values
  ('electronics', 'elektronik,mobilreparation,electronics'),
  ('plumbing', 'vvs,blikkenslager,vvs-mand,plumber,plumbing'),
  ('electrical', 'elektriker,el-installatør,el,electrician'),
  ('appliances', 'hvidevarer,hvidevareservice,appliance,appliances'),
  ('cars', 'bil,mekaniker,autoværksted,bilværksted,car,mechanic'),
  ('carpentry', 'tømrer,snedker,carpenter,joiner'),
  ('painting', 'maler,painter,painting'),
  ('masonry', 'murer,håndværker,mason,bricklayer,builder'),
  ('locksmith', 'låsesmed,sikkerhed,locksmith,security'),
  ('furniture', 'møbel,møbler,furniture'),
  ('bicycles', 'cykel,cykelsmed,cykelværksted,bike,bicycle'),
  ('roofing', 'tagdækker,tag,roofer,roof'),
  ('garden', 'have,gartner,anlægsgartner,garden,gardener'),
  ('heating', 'varme,ventilation,heating'),
  ('clothing', 'tøj,clothes,clothing'),
  ('cleaning', 'rengøring,skadeservice,cleaning,cleaner'),
  ('glass', 'glarmester,vindue,vinduer,glas,glazier,window'),
  ('garage-doors', 'garageport,port,garage door'),
  ('solar', 'solceller,solcelle,solar,solar panels'),
  ('other', 'reparation,repair')) k (slug, words) where k.slug = m.slug;

-- ---------------------------------------------------------------------------
-- Repairs (subcategories)
-- ---------------------------------------------------------------------------
alter table public.service_categories
  add column main_id uuid not null default 'e1ec0000-0000-4000-8000-000000000001'
    references public.main_categories (id) on delete restrict,
  add column device_repair boolean not null default true,
  add column is_other boolean not null default false,
  add column authorisation text check (authorisation in ('el', 'vvs', 'kloak', 'koel')),
  -- Extra search words, Danish and English, separated by commas.
  add column keywords text not null default '' check (char_length(keywords) <= 500);
create index service_categories_main_idx on public.service_categories (main_id, sort_order);

-- The electronics "other" repair exists on the live site; on a new database the seed adds the rest.
insert into public.service_categories (slug, name_da, name_en, sort_order, is_other)
values ('other-hardware-repair', 'Andre hardwarereparationer', 'Other hardware repairs', 110, true)
on conflict (slug) do update set is_other = true;

with s (main, ord, slug, da, en, auth, words) as (values
  ('electronics', 300, 'tablet-repair', 'Tabletreparation', 'Tablet repair', null, 'ipad,tablet'),
  ('electronics', 310, 'computer-repair', 'Computer og bærbar', 'Computer and laptop repair', null, 'computer,pc,laptop,bærbar,macbook'),
  ('electronics', 320, 'game-console-repair', 'Spillekonsol', 'Game console repair', null, 'playstation,xbox,nintendo,switch,konsol,console'),
  ('electronics', 330, 'tv-repair', 'Tv-reparation', 'TV repair', null, 'tv,fjernsyn,television'),
  ('electronics', 340, 'audio-repair', 'Lyd og højttalere', 'Audio and hi-fi repair', null, 'hifi,forstærker,amplifier,høretelefoner,headphones'),

  ('plumbing', 10, 'water-leak', 'Vandlæk og utæthed', 'Water leak', 'vvs', 'læk,utæt,drypper,leak,vandskade,vvs,plumber,blikkenslager'),
  ('plumbing', 20, 'blocked-drain', 'Stoppet afløb', 'Blocked drain', 'kloak', 'afløb,kloak,stoppet,tilstoppet,drain,sewer'),
  ('plumbing', 30, 'tap-repair', 'Vandhane og armatur', 'Tap repair', 'vvs', 'vandhane,hane,blandingsbatteri,tap,faucet'),
  ('plumbing', 40, 'toilet-repair', 'Toilet', 'Toilet repair', 'vvs', 'toilet,wc,cisterne,løber,cistern'),
  ('plumbing', 50, 'pipe-repair', 'Rør', 'Pipe repair', 'vvs', 'rør,sprunget,pipe,burst'),
  ('plumbing', 60, 'water-heater', 'Vandvarmer', 'Water heater', 'vvs', 'vandvarmer,varmtvandsbeholder,varmt vand,boiler,hot water'),
  ('plumbing', 70, 'bathroom-fittings', 'Bad og sanitet', 'Bathroom fittings', 'vvs', 'bruser,badekar,håndvask,shower,bath,sink'),
  ('plumbing', 900, 'other-plumbing', 'Andet VVS-arbejde', 'Other plumbing', 'vvs', ''),

  ('electrical', 10, 'sockets-switches', 'Stikkontakter og afbrydere', 'Sockets and switches', 'el', 'stikkontakt,afbryder,kontakt,socket,switch,elektriker,electrician'),
  ('electrical', 20, 'lighting', 'Lys og lamper', 'Lighting', 'el', 'lampe,lys,spots,light,lamp'),
  ('electrical', 30, 'fuse-board', 'Eltavle og HPFI', 'Fuse board', 'el', 'eltavle,hpfi,sikring,sikringer,fuse,breaker'),
  ('electrical', 40, 'electrical-fault', 'Fejlfinding på el', 'Electrical fault finding', 'el', 'strøm,strømsvigt,kortslutning,power,short circuit'),
  ('electrical', 50, 'ev-charger', 'Ladestander til elbil', 'EV charger', 'el', 'ladestander,ladeboks,elbil,charger'),
  ('electrical', 900, 'other-electrical', 'Andet el-arbejde', 'Other electrical work', 'el', ''),

  ('appliances', 10, 'washing-machine', 'Vaskemaskine', 'Washing machine', null, 'vaskemaskine,washer,centrifugerer'),
  ('appliances', 20, 'tumble-dryer', 'Tørretumbler', 'Tumble dryer', null, 'tørretumbler,dryer'),
  ('appliances', 30, 'dishwasher', 'Opvaskemaskine', 'Dishwasher', null, 'opvaskemaskine,opvasker'),
  ('appliances', 40, 'fridge-freezer', 'Køleskab og fryser', 'Fridge and freezer', 'koel', 'køleskab,fryser,refrigerator'),
  ('appliances', 50, 'oven-hob', 'Ovn og kogeplade', 'Oven and hob', null, 'ovn,komfur,kogeplade,induktion,emhætte,stove,cooker'),
  ('appliances', 60, 'microwave', 'Mikroovn', 'Microwave', null, 'mikrobølgeovn'),
  ('appliances', 70, 'coffee-machine', 'Kaffemaskine', 'Coffee machine', null, 'kaffemaskine,espresso'),
  ('appliances', 80, 'vacuum-cleaner', 'Støvsuger', 'Vacuum cleaner', null, 'støvsuger,robotstøvsuger,hoover,dyson'),
  ('appliances', 900, 'other-appliances', 'Andre hvidevarer', 'Other appliances', null, ''),

  ('cars', 10, 'car-service', 'Service og eftersyn', 'Car service', null, 'bil,service,olieskift,syn,mekaniker,mechanic,garage,oil change'),
  ('cars', 20, 'car-brakes', 'Bremser', 'Car brakes', null, 'bilbremser,bremseklodser,brake pads'),
  ('cars', 30, 'car-tyres', 'Dæk og fælge', 'Car tyres and wheels', null, 'dæk,dækskift,vinterdæk,fælge,tyre,tire'),
  ('cars', 40, 'car-engine', 'Motor og gearkasse', 'Engine and gearbox', null, 'motorlampe,tandrem,gearkasse,kobling,timing belt,clutch'),
  ('cars', 50, 'car-electrics', 'Bilbatteri og elektronik', 'Car battery and electrics', null, 'bilbatteri,starter ikke,generator,car battery'),
  ('cars', 60, 'car-bodywork', 'Karrosseri og lak', 'Bodywork and paint', null, 'bule,ridse,rust,lakering,pladeværksted,dent,scratch'),
  ('cars', 70, 'car-air-con', 'Aircondition i bil', 'Car air conditioning', 'koel', 'aircondition,klimaanlæg,aircon'),
  ('cars', 80, 'windscreen', 'Forrude og bilruder', 'Windscreen and car glass', null, 'forrude,stenslag,bilrude,windshield'),
  ('cars', 90, 'motorcycle-scooter', 'Motorcykel og scooter', 'Motorcycle and scooter', null, 'motorcykel,scooter,knallert,moped'),
  ('cars', 900, 'other-cars', 'Andet til bilen', 'Other car repairs', null, ''),

  ('carpentry', 10, 'door-repair', 'Døre', 'Door repair', null, 'dør,binder,hængsel,hinge,tømrer,snedker,carpenter'),
  ('carpentry', 20, 'floor-repair', 'Gulve', 'Floor repair', null, 'gulv,trægulv,parket,gulvafslibning,parquet,laminate'),
  ('carpentry', 30, 'stairs', 'Trapper og gelændere', 'Stairs and railings', null, 'trappe,gelænder,staircase'),
  ('carpentry', 40, 'kitchen-carpentry', 'Køkken', 'Kitchen', null, 'køkken,skabslåge,bordplade,worktop,cabinet'),
  ('carpentry', 50, 'built-in-cupboards', 'Skabe og hylder', 'Cupboards and shelves', null, 'skab,hylde,reol,garderobe,wardrobe'),
  ('carpentry', 60, 'terrace', 'Terrasse', 'Terrace and decking', null, 'terrasse,træterrasse,deck,decking'),
  ('carpentry', 900, 'other-carpentry', 'Andet tømrer- og snedkerarbejde', 'Other carpentry', null, ''),

  ('painting', 10, 'indoor-painting', 'Indendørs maling', 'Indoor painting', null, 'maler,male,væg,loft,painter,wall,ceiling'),
  ('painting', 20, 'outdoor-painting', 'Udendørs maling', 'Outdoor painting', null, 'facade,facademaling,plankeværk'),
  ('painting', 30, 'wallpaper', 'Tapet', 'Wallpaper', null, 'tapet,tapetsering,filt'),
  ('painting', 40, 'plaster-filling', 'Spartling', 'Filling and skim coating', null, 'spartling,spartle,huller i væg,filler'),
  ('painting', 50, 'woodwork-painting', 'Maling af træværk', 'Painting woodwork', null, 'paneler,vinduer,træværk,skirting'),
  ('painting', 900, 'other-painting', 'Andet malerarbejde', 'Other painting', null, ''),

  ('masonry', 10, 'brickwork', 'Murværk', 'Brickwork', null, 'murer,mur,fuger,mursten,mason,bricklayer'),
  ('masonry', 20, 'tiling', 'Fliser og klinker', 'Tiling', null, 'fliser,klinker,fuge,tiles,grout'),
  ('masonry', 30, 'concrete', 'Beton', 'Concrete', null, 'beton,støbning,fundament,foundation'),
  ('masonry', 40, 'plastering', 'Puds', 'Plastering', null, 'puds,pudsning,revner,cracks,render'),
  ('masonry', 50, 'damp', 'Fugt i bygningen', 'Damp', null, 'fugt,opstigende fugt,kælder,basement'),
  ('masonry', 60, 'small-building-jobs', 'Mindre byggeopgaver', 'Small building jobs', null, 'håndværker,ombygning,builder'),
  ('masonry', 900, 'other-masonry', 'Andet murer- og byggearbejde', 'Other building work', null, ''),

  ('locksmith', 10, 'locked-out', 'Låst ude', 'Locked out', null, 'låst ude,låsesmed,oplukning,locksmith'),
  ('locksmith', 20, 'lock-change', 'Omstilling eller ny lås', 'Lock change', null, 'omstilling,låseskift,cylinder,smart lock'),
  ('locksmith', 30, 'broken-lock', 'Ødelagt lås eller nøgle', 'Broken lock or key', null, 'nøgle knækket,lås,key'),
  ('locksmith', 40, 'alarm-system', 'Alarm', 'Alarm system', null, 'tyverialarm,alarm,burglar'),
  ('locksmith', 50, 'security-camera', 'Overvågningskamera', 'Security camera', null, 'overvågning,cctv'),
  ('locksmith', 60, 'door-phone', 'Dørtelefon', 'Door phone', null, 'dørtelefon,ringeklokke,intercom,doorbell'),
  ('locksmith', 900, 'other-locksmith', 'Andet med låse og sikkerhed', 'Other locks and security', null, ''),

  ('furniture', 10, 'upholstery', 'Polstring og betræk', 'Upholstery', null, 'polstring,møbelpolstrer,betræk,fabric'),
  ('furniture', 20, 'chairs-tables', 'Stole og borde', 'Chairs and tables', null, 'stol,bord,flet,chair,table'),
  ('furniture', 30, 'wood-surfaces', 'Træoverflader', 'Wood surfaces', null, 'slibning,lak,olie,ridser,varnish'),
  ('furniture', 40, 'sofa-repair', 'Sofa', 'Sofa repair', null, 'sofa,hynder,couch,cushion'),
  ('furniture', 50, 'furniture-assembly', 'Samling af møbler', 'Furniture assembly', null, 'ikea,samle,assembly'),
  ('furniture', 900, 'other-furniture', 'Andre møbler', 'Other furniture', null, ''),

  ('bicycles', 10, 'bike-puncture', 'Punktering og dæk', 'Puncture and tyres', null, 'cykel,lappe,punkteret,flat tyre,bike'),
  ('bicycles', 20, 'bike-brakes', 'Cykelbremser', 'Bike brakes', null, 'cykelbremse,håndbremse'),
  ('bicycles', 30, 'bike-gears', 'Gear og kæde', 'Gears and chain', null, 'kæde,cykelgear,chain'),
  ('bicycles', 40, 'bike-wheels', 'Hjul og eger', 'Wheels and spokes', null, 'eger,baghjul,forhjul,spoke'),
  ('bicycles', 50, 'e-bike-motor-battery', 'Elcykel: motor og batteri', 'E-bike motor and battery', null, 'elcykel,cykelbatteri,ebike'),
  ('bicycles', 60, 'cargo-bike', 'Ladcykel', 'Cargo bike', null, 'ladcykel,christiania'),
  ('bicycles', 70, 'bike-service', 'Cykelservice', 'Bike service', null, 'cykelsmed,cykelmekaniker,eftersyn'),
  ('bicycles', 80, 'e-scooter', 'Elløbehjul', 'E-scooter', null, 'elløbehjul,løbehjul'),
  ('bicycles', 900, 'other-bicycles', 'Andet til cyklen', 'Other bike repairs', null, ''),

  ('roofing', 10, 'roof-leak', 'Utæt tag', 'Roof leak', null, 'utæt tag,tag,tagdækker,roofer'),
  ('roofing', 20, 'roof-tiles', 'Tagsten', 'Roof tiles', null, 'tagsten,rygning,storm'),
  ('roofing', 30, 'flat-roof', 'Fladt tag', 'Flat roof', null, 'tagpap,roofing felt'),
  ('roofing', 40, 'gutters', 'Tagrender og nedløb', 'Gutters and downpipes', null, 'tagrende,nedløbsrør,rensning,gutter'),
  ('roofing', 50, 'skylight', 'Ovenlys', 'Skylight', null, 'ovenlysvindue,velux'),
  ('roofing', 60, 'chimney', 'Skorsten', 'Chimney', null, 'skorsten,inddækning,flashing'),
  ('roofing', 900, 'other-roofing', 'Andet tagarbejde', 'Other roofing', null, ''),

  ('garden', 10, 'fence', 'Hegn og låger', 'Fences and garden gates', null, 'hegn,stakit,plankeværk,fence'),
  ('garden', 20, 'paving', 'Belægning', 'Paving', null, 'indkørsel,brosten,driveway,anlægsgartner'),
  ('garden', 30, 'trees-hedges', 'Træer og hække', 'Trees and hedges', null, 'træfældning,hæk,klippe,beskæring,gardener,gartner'),
  ('garden', 40, 'garden-machines', 'Havemaskiner', 'Garden machines', null, 'plæneklipper,robotplæneklipper,motorsav,lawnmower'),
  ('garden', 50, 'shed', 'Skur og carport', 'Shed and carport', null, 'skur,carport,drivhus,greenhouse'),
  ('garden', 900, 'other-garden', 'Andet i haven', 'Other garden repairs', null, ''),

  ('heating', 10, 'radiator', 'Radiator og gulvvarme', 'Radiator and underfloor heating', 'vvs', 'radiator,termostat,gulvvarme,thermostat,varme'),
  ('heating', 20, 'boiler', 'Gas- og oliefyr', 'Gas and oil boiler', 'vvs', 'gasfyr,oliefyr,kedel,pillefyr'),
  ('heating', 30, 'heat-pump', 'Varmepumpe', 'Heat pump', 'koel', 'varmepumpe,luft til luft'),
  ('heating', 40, 'district-heating', 'Fjernvarme', 'District heating', 'vvs', 'fjernvarme,fjernvarmeunit'),
  ('heating', 50, 'ventilation', 'Ventilation', 'Ventilation', null, 'udsugning,ventilator,genvex,extractor fan'),
  ('heating', 60, 'air-conditioning', 'Aircondition i bolig', 'Home air conditioning', 'koel', 'klimaanlæg,køling'),
  ('heating', 900, 'other-heating', 'Andet med varme og ventilation', 'Other heating and ventilation', 'vvs', ''),

  ('clothing', 10, 'tailoring', 'Skrædder og tilretning', 'Tailoring', null, 'skrædder,lægge op,sy,tailor,hem'),
  ('clothing', 20, 'zip-repair', 'Lynlås', 'Zip repair', null, 'lynlås,zipper'),
  ('clothing', 30, 'shoe-repair', 'Sko og støvler', 'Shoe repair', null, 'skomager,sål,hæl,cobbler,sole,heel'),
  ('clothing', 40, 'bags-leather', 'Tasker og læder', 'Bags and leather', null, 'taske,læder,skind,kuffert,suitcase'),
  ('clothing', 50, 'jewellery', 'Smykker', 'Jewellery', null, 'guldsmed,ring,halskæde,jewelry,goldsmith'),
  ('clothing', 60, 'watches', 'Ure', 'Watches and clocks', null, 'urmager,armbåndsur,urrem,watchmaker'),
  ('clothing', 900, 'other-clothing', 'Andet tøj og tilbehør', 'Other clothing and accessories', null, ''),

  ('cleaning', 10, 'deep-cleaning', 'Hovedrengøring', 'Deep cleaning', null, 'rengøring,flytterengøring,cleaner,cleaning'),
  ('cleaning', 20, 'carpet-sofa-cleaning', 'Rens af tæpper og sofa', 'Carpet and sofa cleaning', null, 'tæpperens,sofarens,plet,stain'),
  ('cleaning', 30, 'water-damage-home', 'Vandskade i bolig', 'Water damage at home', null, 'vandskade,affugtning,oversvømmelse,flood'),
  ('cleaning', 40, 'mould', 'Skimmelsvamp', 'Mould', null, 'skimmel,skimmelsvamp,mold'),
  ('cleaning', 50, 'graffiti', 'Graffiti og facaderens', 'Graffiti and facade cleaning', null, 'facaderens,algebehandling,højtryksrens'),
  ('cleaning', 60, 'fire-smoke-damage', 'Brand- og røgskade', 'Fire and smoke damage', null, 'brandskade,røg,sod,soot'),
  ('cleaning', 900, 'other-cleaning', 'Anden rengøring og skadeservice', 'Other cleaning and restoration', null, ''),

  ('glass', 10, 'broken-pane', 'Knust rude', 'Broken pane', null, 'rude,glarmester,glazier,knust'),
  ('glass', 20, 'double-glazing', 'Termorude', 'Double glazing', null, 'termorude,punkteret rude,dug,condensation'),
  ('glass', 30, 'window-frame', 'Vinduesramme', 'Window frame', null, 'vindue,ramme,råd,rot'),
  ('glass', 40, 'window-sealing', 'Tætning og fuger', 'Sealing', null, 'træk,tætningsliste,draught'),
  ('glass', 50, 'mirrors-glass', 'Spejle og glasplader', 'Mirrors and glass tops', null, 'spejl,brusevæg,mirror,shower screen'),
  ('glass', 900, 'other-glass', 'Andet glas og vinduer', 'Other glass and windows', null, ''),

  ('garage-doors', 10, 'garage-door', 'Garageport', 'Garage door', null, 'garageport,port'),
  ('garage-doors', 20, 'garage-door-motor', 'Portmotor og fjernbetjening', 'Door motor and remote', null, 'portåbner,fjernbetjening,remote'),
  ('garage-doors', 30, 'garage-door-spring', 'Fjedre og wirer', 'Springs and cables', null, 'fjeder,wire'),
  ('garage-doors', 40, 'driveway-gate', 'Låge og indkørselsport', 'Driveway gate', null, 'automatisk låge,gate'),
  ('garage-doors', 50, 'automatic-door', 'Automatisk dør', 'Automatic door', null, 'skydedør,sliding door,dørpumpe'),
  ('garage-doors', 900, 'other-garage-doors', 'Andre porte og døre', 'Other garage and automatic doors', null, ''),

  ('solar', 10, 'solar-fault', 'Fejl på solcelleanlæg', 'Solar system fault', 'el', 'solceller,solcelle,solar'),
  ('solar', 20, 'solar-inverter', 'Inverter', 'Inverter', 'el', 'inverter,vekselretter'),
  ('solar', 30, 'home-battery', 'Husbatteri', 'Home battery', 'el', 'husstandsbatteri,powerwall'),
  ('solar', 40, 'solar-panel-cleaning', 'Rens af solceller', 'Solar panel cleaning', null, 'rens solceller'),
  ('solar', 900, 'other-solar', 'Andet med grøn energi', 'Other renewable energy', 'el', 'vindmølle,wind turbine'),

  ('other', 10, 'musical-instruments', 'Musikinstrumenter', 'Musical instruments', null, 'guitar,klaver,piano,instrument'),
  ('other', 20, 'toys-baby-gear', 'Legetøj og barnevogne', 'Toys and prams', null, 'legetøj,barnevogn,klapvogn,pram,stroller'),
  ('other', 30, 'sports-equipment', 'Sportsudstyr', 'Sports equipment', null, 'fitness,løbebånd,ski,treadmill'),
  ('other', 40, 'boats', 'Både', 'Boats', null, 'båd,påhængsmotor,outboard'),
  ('other', 50, 'power-tools', 'Værktøj', 'Power tools', null, 'boremaskine,værktøj,drill'),
  ('other', 60, 'handyman', 'Handyman', 'Handyman', null, 'handyman,småopgaver,ophæng'),
  ('other', 900, 'other-repairs', 'Noget helt andet', 'Something else', null, '')
)
insert into public.service_categories (slug, name_da, name_en, sort_order, main_id, device_repair, is_other, authorisation, keywords)
select s.slug, s.da, s.en, s.ord, m.id, false, s.ord = 900, s.auth, s.words
  from s join public.main_categories m on m.slug = s.main;

-- ---------------------------------------------------------------------------
-- How far a customer may be from a workshop to be matched (admin setting)
-- ---------------------------------------------------------------------------
alter table public.site_settings drop constraint if exists site_settings_key_check;
alter table public.site_settings add constraint site_settings_key_check check (key in (
  'support_email', 'support_phone', 'bookings_paused',
  'announcement_da', 'announcement_en',
  'hero_title_da', 'hero_title_en', 'hero_subtitle_da', 'hero_subtitle_en',
  'job_reply_hours', 'job_step_hours', 'task_match_km'));
insert into public.site_settings (key, value) values ('task_match_km', '30') on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- Authorisations
-- ---------------------------------------------------------------------------
create table public.partner_authorisations (
  partner_id  uuid not null references public.partners (id) on delete cascade,
  kind        text not null check (kind in ('el', 'vvs', 'kloak', 'koel')),
  number      text not null check (char_length(number) between 2 and 60),
  status      text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  primary key (partner_id, kind)
);
alter table public.partner_authorisations enable row level security;
create policy partner_authorisations_select on public.partner_authorisations
  for select to authenticated
  using (private.is_partner_member(partner_id) or (select private.is_admin()));
revoke all on public.partner_authorisations from anon;
revoke insert, update, delete on public.partner_authorisations from authenticated;
grant select on public.partner_authorisations to authenticated;

create function public.submit_partner_authorisation(p_partner_id uuid, p_kind text, p_number text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_number text := trim(coalesce(p_number, ''));
begin
  if not private.is_partner_member(p_partner_id, array['owner', 'manager']::public.partner_member_role[]) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_kind not in ('el', 'vvs', 'kloak', 'koel') or char_length(v_number) not between 2 and 60 then
    raise exception 'bad authorisation' using errcode = '22023', hint = 'number';
  end if;
  insert into public.partner_authorisations (partner_id, kind, number, created_by)
  values (p_partner_id, p_kind, v_number, (select auth.uid()))
  on conflict (partner_id, kind) do update
    set number = excluded.number, status = 'pending', created_by = excluded.created_by,
        created_at = now(), reviewed_by = null, reviewed_at = null
    -- Saving the same number again keeps the approval.
    where public.partner_authorisations.number <> excluded.number
       or public.partner_authorisations.status = 'rejected';
end;
$$;

create function public.review_partner_authorisation(p_partner_id uuid, p_kind text, p_approve boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  update public.partner_authorisations
     set status = case when p_approve then 'approved' else 'rejected' end,
         reviewed_by = (select auth.uid()), reviewed_at = now()
   where partner_id = p_partner_id and kind = p_kind;
  if not found then
    raise exception 'not found' using errcode = 'P0002';
  end if;
  perform private.write_audit_log('partner.authorisation_reviewed', 'partner', p_partner_id::text,
    jsonb_build_object('kind', p_kind, 'approved', p_approve));
end;
$$;

-- Which checked authorisations professionals have (kind only), for the badge on offers.
create function public.partner_approved_authorisations(p_partner_ids uuid[])
returns table (partner_id uuid, kind text)
language sql
stable
security definer
set search_path = ''
as $$
  select a.partner_id, a.kind from public.partner_authorisations a
    join public.partners p on p.id = a.partner_id and p.status = 'approved'
   where a.partner_id = any (p_partner_ids[1:200]) and a.status = 'approved';
$$;

-- ---------------------------------------------------------------------------
-- Requests: new answers
-- ---------------------------------------------------------------------------
alter table public.repair_tasks
  add column details        jsonb not null default '{}'::jsonb,
  add column budget_type    text not null default 'fixed' check (budget_type in ('fixed', 'range', 'open')),
  add column budget_max_ore integer check (budget_max_ore is null or budget_max_ore between 100 and 10000000),
  add column city           text check (char_length(city) <= 100),
  add column urgency        text not null default 'flexible' check (urgency in ('urgent', 'week', 'flexible')),
  add column preferred_date date,
  add column service_types  public.repair_service_type[] not null default '{dropoff}'
                            check (cardinality(service_types) between 1 and 3),
  add column location       extensions.geography(Point, 4326),
  add column notified_at    timestamptz;
update public.repair_tasks set budget_type = 'open' where budget_ore is null;
alter table public.repair_tasks add constraint repair_tasks_budget_matches_type check (
  (budget_type = 'open' and budget_ore is null and budget_max_ore is null)
  or (budget_type = 'fixed' and budget_ore is not null and budget_max_ore is null)
  or (budget_type = 'range' and budget_ore is not null and budget_max_ore > budget_ore));
alter table public.repair_task_offers
  add column service_type public.repair_service_type not null default 'dropoff',
  add column notified_at timestamptz;

-- Photos and videos share photo_paths: up to 8 pictures and 2 short videos.
alter table public.repair_tasks drop constraint repair_tasks_photo_paths_check;
alter table public.repair_tasks add constraint repair_tasks_photo_paths_check check (cardinality(photo_paths) <= 10);
create or replace function private.task_of_photo_path(p_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case when p_name ~ '^tasks/[0-9a-f-]{36}/[a-z0-9-]+\.(jpg|png|webp|mp4|webm|mov)$' then substring(p_name from 7 for 36)::uuid end;
$$;
update storage.buckets
   set file_size_limit = 20971520,
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime']
 where id = 'task-photos';

-- ---------------------------------------------------------------------------
-- Matching
-- ---------------------------------------------------------------------------
-- True when a professional offers the repair, works one of the ways the customer
-- allows, and covers the area. A request in an "other" repair reaches everyone
-- in that main category. Without a position, the area is not checked.
create function private.partner_matches_task(p_partner_id uuid, p_task_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.repair_tasks t
      join public.service_categories c on c.id = t.category_id
      join public.partners p on p.id = p_partner_id and p.status = 'approved'
     where t.id = p_task_id
       and exists (
         select 1 from public.partner_services ps
           join public.service_categories pc on pc.id = ps.category_id
          where ps.partner_id = p.id and ps.active
            and (ps.category_id = t.category_id or (c.is_other and pc.main_id = c.main_id)))
       and (('dropoff' = any (t.service_types) and p.offers_dropoff)
            or ('pickup' = any (t.service_types) and p.offers_pickup)
            or ('home_visit' = any (t.service_types) and p.offers_home_visit))
       and (t.location is null
            or exists (
              select 1 from public.service_areas sa
               where sa.partner_id = p.id and sa.active
                 and extensions.st_dwithin(sa.center, t.location, (sa.radius_km * 1000)::double precision))
            or ('dropoff' = any (t.service_types) and p.offers_dropoff and exists (
              select 1 from public.partner_locations l
               where l.partner_id = p.id
                 and extensions.st_dwithin(l.location, t.location, 1000 * coalesce(
                   (select case when s.value ~ '^[0-9]{1,4}$' then s.value::double precision end
                      from public.site_settings s where s.key = 'task_match_km'), 0))))));
$$;

create function private.has_authorisation_for(p_partner_id uuid, p_category_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (
    select 1 from public.service_categories c
     where c.id = p_category_id and c.authorisation is not null
       and not exists (select 1 from public.partner_authorisations a
                        where a.partner_id = p_partner_id and a.kind = c.authorisation and a.status = 'approved'));
$$;

-- Who may see a request: its customer, admins, members of a matching approved
-- professional while it is open, and professionals that made an offer on it.
create or replace function private.can_view_task(p_task_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.repair_tasks t
     where t.id = p_task_id
       and (t.customer_id = (select auth.uid())
            or private.is_admin()
            or (t.status = 'open' and t.open_until > now() and exists (
                  select 1 from public.partner_employees pe
                   where pe.user_id = (select auth.uid()) and pe.active
                     and private.partner_matches_task(pe.partner_id, t.id)))
            or exists (select 1 from public.repair_task_offers o
                        where o.task_id = t.id and private.is_partner_member(o.partner_id))));
$$;

revoke execute on function private.partner_matches_task(uuid, uuid), private.has_authorisation_for(uuid, uuid) from public;

-- The open requests one professional may answer, and whether an authorisation is missing.
create function public.partner_open_tasks(p_partner_id uuid)
returns table (task_id uuid, missing_authorisation text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_partner_member(p_partner_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
    select t.id, case when private.has_authorisation_for(p_partner_id, t.category_id) then null else c.authorisation end
      from public.repair_tasks t join public.service_categories c on c.id = t.category_id
     where t.status = 'open' and t.open_until > now() and private.partner_matches_task(p_partner_id, t.id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Posting, media, offers, picking an offer
-- ---------------------------------------------------------------------------
-- Known answers only, each a short text.
create function private.clean_task_details(p jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(e.key, left(trim(e.value), 100)), '{}'::jsonb)
    from jsonb_each_text(case when jsonb_typeof(p) = 'object' then p else '{}'::jsonb end) e
   where e.key in ('make', 'model', 'year', 'mileage', 'fuel', 'applianceType', 'brand', 'age', 'damage',
                   'propertyType', 'floor', 'size', 'itemType', 'material')
     and trim(coalesce(e.value, '')) <> '';
$$;

drop function public.create_repair_task(text, text, text, text, integer, text);
create function public.create_repair_task(
  p_category_slug text,
  p_brand_slug text,
  p_device_model text,
  p_description text,
  p_budget_ore integer,
  p_postcode text,
  p_details jsonb default '{}'::jsonb,
  p_budget_type text default null,
  p_budget_max_ore integer default null,
  p_city text default null,
  p_urgency text default 'flexible',
  p_preferred_date date default null,
  p_service_types text[] default array['dropoff'],
  p_lat double precision default null,
  p_lng double precision default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_category uuid;
  v_brand uuid;
  v_id uuid;
  v_type text := coalesce(p_budget_type, case when p_budget_ore is null then 'open' else 'fixed' end);
  v_types public.repair_service_type[];
begin
  if v_uid is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  select c.id into v_category from public.service_categories c
    join public.main_categories m on m.id = c.main_id and m.active
   where c.slug = p_category_slug and c.active;
  if v_category is null then
    raise exception 'choose a repair' using errcode = '22023', hint = 'category';
  end if;
  if nullif(p_brand_slug, '') is not null then
    select id into v_brand from public.brands where slug = p_brand_slug and active;
    if v_brand is null then
      raise exception 'unknown brand' using errcode = '22023', hint = 'brand';
    end if;
  end if;
  select array_agg(distinct x::public.repair_service_type) into v_types
    from unnest(p_service_types) x where x in ('dropoff', 'pickup', 'home_visit');
  if v_types is null then
    raise exception 'choose where the repair can be done' using errcode = '22023', hint = 'serviceTypes';
  end if;
  if p_preferred_date is not null
     and p_preferred_date not between (now() at time zone 'Europe/Copenhagen')::date
                                  and (now() at time zone 'Europe/Copenhagen')::date + 365 then
    raise exception 'bad date' using errcode = '22023', hint = 'preferredDate';
  end if;
  if (select count(*) from public.repair_tasks
       where customer_id = v_uid and status in ('pending_review', 'open')) >= 5 then
    raise exception 'too many open tasks' using errcode = '22023', hint = 'too_many';
  end if;
  insert into public.repair_tasks (
    customer_id, category_id, brand_id, device_model, description, postcode, city, details,
    budget_type, budget_ore, budget_max_ore, urgency, preferred_date, service_types, location)
  values (
    v_uid, v_category, v_brand, trim(p_device_model), trim(p_description),
    nullif(trim(p_postcode), ''), nullif(trim(p_city), ''), private.clean_task_details(p_details),
    v_type, case when v_type <> 'open' then p_budget_ore end, case when v_type = 'range' then p_budget_max_ore end,
    coalesce(p_urgency, 'flexible'), p_preferred_date, v_types,
    -- Denmark only; anything else is saved without a position.
    case when p_lat between 54.4 and 57.9 and p_lng between 7.9 and 15.3
         then extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography end)
  returning id into v_id;
  perform private.write_audit_log('repair_task.created', 'repair_task', v_id::text, '{}'::jsonb);
  return v_id;
end;
$$;

create or replace function public.set_repair_task_photos(p_task_id uuid, p_paths text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_path text;
  v_videos int := 0;
begin
  if not exists (select 1 from public.repair_tasks
                  where id = p_task_id and customer_id = (select auth.uid()) and status = 'pending_review') then
    raise exception 'task not found' using errcode = 'P0002';
  end if;
  foreach v_path in array coalesce(p_paths, '{}') loop
    if private.task_of_photo_path(v_path) is distinct from p_task_id then
      raise exception 'bad path' using errcode = '22023', hint = 'photos';
    end if;
    if v_path ~ '\.(mp4|webm|mov)$' then v_videos := v_videos + 1; end if;
  end loop;
  if v_videos > 2 or cardinality(coalesce(p_paths, '{}')) - v_videos > 8 then
    raise exception 'at most 8 photos and 2 videos' using errcode = '22023', hint = 'photos';
  end if;
  update public.repair_tasks set photo_paths = coalesce(p_paths, '{}') where id = p_task_id;
end;
$$;

drop function public.send_task_offer(uuid, uuid, integer, text);
create function public.send_task_offer(
  p_task_id uuid, p_partner_id uuid, p_amount_ore integer, p_note text default null, p_service_type text default null)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id bigint;
  v_task public.repair_tasks;
  v_partner public.partners;
  v_type public.repair_service_type;
begin
  if not private.is_partner_member(p_partner_id, array['owner', 'manager']::public.partner_member_role[]) then
    raise exception 'only an owner or manager can send offers' using errcode = '42501';
  end if;
  select * into v_partner from public.partners where id = p_partner_id and status = 'approved';
  if v_partner.id is null then
    raise exception 'shop not available' using errcode = '22023', hint = 'partner';
  end if;
  select * into v_task from public.repair_tasks where id = p_task_id and status = 'open' and open_until > now();
  if v_task.id is null
     or not (private.partner_matches_task(p_partner_id, p_task_id)
             or exists (select 1 from public.repair_task_offers where task_id = p_task_id and partner_id = p_partner_id)) then
    raise exception 'task is not open' using errcode = '22023', hint = 'task';
  end if;
  if not private.has_authorisation_for(p_partner_id, v_task.category_id) then
    raise exception 'an approved authorisation is needed' using errcode = '22023', hint = 'authorisation';
  end if;
  if p_amount_ore is null or p_amount_ore not between 100 and 10000000 then
    raise exception 'bad amount' using errcode = '22023', hint = 'amount';
  end if;
  -- The way of working: the one asked for, else the first both sides allow.
  select x into v_type from unnest(v_task.service_types) x
   where ((x = 'dropoff' and v_partner.offers_dropoff) or (x = 'pickup' and v_partner.offers_pickup)
          or (x = 'home_visit' and v_partner.offers_home_visit))
     and (nullif(p_service_type, '') is null or x::text = p_service_type)
   order by x limit 1;
  if v_type is null then
    raise exception 'service type not possible' using errcode = '22023', hint = 'service_type';
  end if;
  update public.repair_task_offers set status = 'withdrawn', decided_at = now()
   where task_id = p_task_id and partner_id = p_partner_id and status = 'pending';
  insert into public.repair_task_offers (task_id, partner_id, amount_ore, note, service_type, created_by)
  values (p_task_id, p_partner_id, p_amount_ore, nullif(left(trim(coalesce(p_note, '')), 1000), ''), v_type, (select auth.uid()))
  returning id into v_id;
  perform private.write_audit_log('repair_task.offer_sent', 'repair_task', p_task_id::text,
    jsonb_build_object('offer_id', v_id, 'partner_id', p_partner_id, 'amount_ore', p_amount_ore, 'service_type', v_type));
  return v_id;
end;
$$;

drop function public.accept_task_offer(bigint, text, text, timestamptz);
create function public.accept_task_offer(
  p_offer_id bigint,
  p_contact_name text,
  p_contact_phone text,
  p_preferred_time timestamptz default null,
  p_street text default null,
  p_postcode text default null,
  p_city text default null
)
returns table (job_id uuid, reference text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_offer public.repair_task_offers;
  v_task public.repair_tasks;
  v_id uuid;
  v_ref text;
  v_away boolean;
begin
  select * into v_offer from public.repair_task_offers where id = p_offer_id for update;
  if v_offer.id is null then
    raise exception 'offer not found' using errcode = 'P0002';
  end if;
  select * into v_task from public.repair_tasks where id = v_offer.task_id for update;
  if v_task.customer_id is distinct from v_uid then
    raise exception 'offer not found' using errcode = 'P0002';
  end if;
  if v_task.status <> 'open' or v_offer.status <> 'pending' then
    raise exception 'offer is no longer open' using errcode = '22023', hint = 'offer';
  end if;
  if not exists (select 1 from public.partners where id = v_offer.partner_id and status = 'approved')
     or not private.has_authorisation_for(v_offer.partner_id, v_task.category_id) then
    raise exception 'shop not available' using errcode = '22023', hint = 'partner';
  end if;
  if char_length(trim(coalesce(p_contact_name, ''))) not between 1 and 200 then
    raise exception 'name required' using errcode = '22023', hint = 'contact_name';
  end if;
  if char_length(trim(coalesce(p_contact_phone, ''))) not between 6 and 32 then
    raise exception 'phone required' using errcode = '22023', hint = 'contact_phone';
  end if;
  if p_preferred_time is not null and p_preferred_time < now() then
    raise exception 'preferred time is in the past' using errcode = '22023', hint = 'preferred_time';
  end if;
  -- A home visit or collection needs the address. Only the picked professional sees it.
  v_away := v_offer.service_type <> 'dropoff';
  if v_away and (char_length(trim(coalesce(p_street, ''))) not between 2 and 200
                 or trim(coalesce(p_postcode, '')) !~ '^[0-9]{4}$'
                 or char_length(trim(coalesce(p_city, ''))) not between 1 and 100) then
    raise exception 'address required' using errcode = '22023', hint = 'address';
  end if;

  v_ref := 'RNM-' || to_char(now() at time zone 'Europe/Copenhagen', 'YYYY') || '-'
           || lpad(nextval('public.repair_job_reference_seq')::text, 6, '0');
  insert into public.repair_jobs (
    reference, customer_id, partner_id, category_id, brand_id, device_model, problem_description,
    service_type, preferred_time, contact_name, contact_phone, street, postcode, city,
    quoted_price_ore, approved_price_ore, status
  ) values (
    v_ref, v_uid, v_offer.partner_id, v_task.category_id, v_task.brand_id, left(v_task.device_model, 100),
    v_task.description, v_offer.service_type, p_preferred_time, trim(p_contact_name), trim(p_contact_phone),
    case when v_away then trim(p_street) end, case when v_away then trim(p_postcode) end, case when v_away then trim(p_city) end,
    v_offer.amount_ore, v_offer.amount_ore, 'accepted'
  ) returning id into v_id;
  insert into public.repair_job_status_history (job_id, status, changed_by, actor_kind, note, partner_id)
  values (v_id, 'accepted', v_uid, 'customer', 'Offer picked on the task board', v_offer.partner_id);
  insert into public.repair_job_quotes (job_id, amount_ore, note, status, created_by, decided_by, decided_at)
  values (v_id, v_offer.amount_ore, v_offer.note, 'approved', v_offer.created_by, v_uid, now());

  update public.repair_task_offers set status = 'accepted', decided_at = now() where id = p_offer_id;
  update public.repair_task_offers set status = 'declined', decided_at = now()
   where task_id = v_task.id and status = 'pending';
  update public.repair_tasks set status = 'assigned', job_id = v_id where id = v_task.id;
  perform private.write_audit_log('repair_task.offer_accepted', 'repair_task', v_task.id::text,
    jsonb_build_object('offer_id', p_offer_id, 'job_id', v_id, 'reference', v_ref));
  return query select v_id, v_ref;
end;
$$;

-- ---------------------------------------------------------------------------
-- E-mail notices: addresses go to the server only, once per request / offer.
-- ---------------------------------------------------------------------------
create function public.claim_task_match_emails(p_task_id uuid)
returns table (email text, category_da text, area text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.repair_tasks set notified_at = now()
   where id = p_task_id and status = 'open' and notified_at is null;
  if not found then return; end if;
  return query
    select distinct p.email, c.name_da, coalesce(nullif(concat_ws(' ', t.postcode, t.city), ''), '')
      from public.repair_tasks t
      join public.service_categories c on c.id = t.category_id
      join public.partners p on p.status = 'approved' and p.email is not null
     where t.id = p_task_id and private.partner_matches_task(p.id, t.id);
end;
$$;

create function public.claim_task_offer_email(p_offer_id bigint)
returns table (email text, locale text, title text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.repair_task_offers set notified_at = now()
   where id = p_offer_id and status = 'pending' and notified_at is null;
  if not found then return; end if;
  return query
    select u.email::text, coalesce(pr.preferred_locale, 'da'), t.device_model
      from public.repair_task_offers o
      join public.repair_tasks t on t.id = o.task_id
      join auth.users u on u.id = t.customer_id
      left join public.profiles pr on pr.id = t.customer_id
     where o.id = p_offer_id and u.email is not null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Joining: the trades and working area of a new application
-- ---------------------------------------------------------------------------
create function public.set_application_trades(p_partner_id uuid, p_category_slugs text[], p_radius_km numeric)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if not private.is_partner_member(p_partner_id, array['owner']::public.partner_member_role[])
     or not exists (select 1 from public.partners where id = p_partner_id and status = 'pending') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  insert into public.partner_services (partner_id, category_id, active)
  select p_partner_id, c.id, true from public.service_categories c
   where c.active and c.slug = any (p_category_slugs)
  on conflict (partner_id, category_id) do update set active = true;
  get diagnostics v_count = row_count;
  if p_radius_km between 1 and 500
     and not exists (select 1 from public.service_areas where partner_id = p_partner_id) then
    insert into public.service_areas (partner_id, center, radius_km)
    select p_partner_id, l.location, p_radius_km from public.partner_locations l
     where l.partner_id = p_partner_id limit 1;
  end if;
  return v_count;
end;
$$;

-- The current platform-wide commission in percent, for the page that invites
-- professionals. Null when the admin has no percentage rule for everyone.
create function public.public_commission_percent()
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select r.percent_bp / 100.0 from private.commission_rule_for(null, null, (now() at time zone 'Europe/Copenhagen')::date) r
   where r.kind = 'percent';
$$;
grant execute on function public.public_commission_percent() to anon, authenticated;

revoke execute on function
  public.create_repair_task(text, text, text, text, integer, text, jsonb, text, integer, text, text, date, text[], double precision, double precision),
  public.send_task_offer(uuid, uuid, integer, text, text),
  public.accept_task_offer(bigint, text, text, timestamptz, text, text, text),
  public.partner_open_tasks(uuid),
  public.submit_partner_authorisation(uuid, text, text),
  public.review_partner_authorisation(uuid, text, boolean),
  public.partner_approved_authorisations(uuid[]),
  public.set_application_trades(uuid, text[], numeric),
  public.claim_task_match_emails(uuid),
  public.claim_task_offer_email(bigint)
  from public, anon, authenticated;
grant execute on function
  public.create_repair_task(text, text, text, text, integer, text, jsonb, text, integer, text, text, date, text[], double precision, double precision),
  public.send_task_offer(uuid, uuid, integer, text, text),
  public.accept_task_offer(bigint, text, text, timestamptz, text, text, text),
  public.partner_open_tasks(uuid),
  public.submit_partner_authorisation(uuid, text, text),
  public.review_partner_authorisation(uuid, text, boolean),
  public.partner_approved_authorisations(uuid[]),
  public.set_application_trades(uuid, text[], numeric)
  to authenticated;
grant execute on function
  public.claim_task_match_emails(uuid),
  public.claim_task_offer_email(bigint)
  to service_role;
