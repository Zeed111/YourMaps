import type { BoundingBox, LngLat, PlaceCategory, PlaceResult } from '@/types/map';
import { foldDiacritics, normalizePhQuery, parseDirectGeoQuery } from './phQueryNormalizer';
import { encodePlusCode } from './plusCode';

interface BuiltinSeed {
  id: string;
  name: string;
  category: PlaceCategory;
  barangay?: string;
  city: string;
  province: string;
  street?: string;
  lat: number;
  lon: number;
  aliases?: string[];
  importance: number;
}

const RAW_SEEDS: BuiltinSeed[] = [
  // --- NCR / Metro Manila Cities & CBDs ---
  { id: 'ph-manila', name: 'Manila', category: 'landmark', city: 'Manila', province: 'Metro Manila', lat: 14.5995, lon: 120.9842, aliases: ['City of Manila', 'NCR'], importance: 98 },
  { id: 'ph-qc', name: 'Quezon City', category: 'landmark', city: 'Quezon City', province: 'Metro Manila', lat: 14.676, lon: 121.0437, aliases: ['QC', 'Kyusi', 'NCR'], importance: 97 },
  { id: 'ph-makati', name: 'Makati', category: 'landmark', barangay: 'Poblacion', city: 'Makati', province: 'Metro Manila', lat: 14.5547, lon: 121.0244, aliases: ['Makati CBD', 'Ayala', 'NCR'], importance: 96 },
  { id: 'ph-bgc', name: 'Bonifacio Global City', category: 'landmark', barangay: 'Fort Bonifacio', city: 'Taguig', province: 'Metro Manila', lat: 14.5515, lon: 121.0498, aliases: ['BGC', 'The Fort', 'Global City'], importance: 95 },
  { id: 'ph-taguig', name: 'Taguig', category: 'landmark', city: 'Taguig', province: 'Metro Manila', lat: 14.5176, lon: 121.0509, aliases: ['NCR'], importance: 88 },
  { id: 'ph-pasig', name: 'Pasig', category: 'landmark', barangay: 'San Antonio', city: 'Pasig', province: 'Metro Manila', lat: 14.5764, lon: 121.0851, aliases: ['Ortigas', 'Ortigas Center', 'NCR'], importance: 90 },
  { id: 'ph-mandaluyong', name: 'Mandaluyong', category: 'landmark', barangay: 'Wack-Wack', city: 'Mandaluyong', province: 'Metro Manila', lat: 14.5794, lon: 121.0359, aliases: ['NCR'], importance: 86 },
  { id: 'ph-pasay', name: 'Pasay', category: 'landmark', city: 'Pasay', province: 'Metro Manila', lat: 14.5378, lon: 121.0014, aliases: ['NCR'], importance: 88 },
  { id: 'ph-paranaque', name: 'Parañaque', category: 'landmark', city: 'Parañaque', province: 'Metro Manila', lat: 14.4793, lon: 121.0198, aliases: ['Paranaque', 'BF Homes', 'NCR'], importance: 86 },
  { id: 'ph-laspinas', name: 'Las Piñas', category: 'landmark', city: 'Las Piñas', province: 'Metro Manila', lat: 14.4445, lon: 120.9939, aliases: ['Las Pinas', 'Alabang-Zapote', 'NCR'], importance: 84 },
  { id: 'ph-muntinlupa', name: 'Muntinlupa', category: 'landmark', barangay: 'Alabang', city: 'Muntinlupa', province: 'Metro Manila', lat: 14.4081, lon: 121.0415, aliases: ['Alabang', 'Filinvest', 'NCR'], importance: 87 },
  { id: 'ph-marikina', name: 'Marikina', category: 'landmark', city: 'Marikina', province: 'Metro Manila', lat: 14.6507, lon: 121.1029, aliases: ['NCR'], importance: 84 },
  { id: 'ph-san-juan', name: 'San Juan', category: 'landmark', barangay: 'Greenhills', city: 'San Juan', province: 'Metro Manila', lat: 14.6019, lon: 121.0355, aliases: ['Greenhills', 'NCR'], importance: 83 },
  { id: 'ph-caloocan', name: 'Caloocan', category: 'landmark', city: 'Caloocan', province: 'Metro Manila', lat: 14.6571, lon: 120.9841, aliases: ['Monumento', 'NCR'], importance: 85 },
  { id: 'ph-valenzuela', name: 'Valenzuela', category: 'landmark', city: 'Valenzuela', province: 'Metro Manila', lat: 14.7011, lon: 120.983, aliases: ['NCR'], importance: 82 },

  // --- Major NCR Malls, Landmarks, Airports, Terminals & Hospitals ---
  { id: 'ph-moa', name: 'SM Mall of Asia', category: 'mall', barangay: 'Barangay 76', city: 'Pasay', province: 'Metro Manila', street: 'Seaside Blvd', lat: 14.5352, lon: 120.9822, aliases: ['MOA', 'SM MOA'], importance: 95 },
  { id: 'ph-sm-megamall', name: 'SM Megamall', category: 'mall', barangay: 'Wack-Wack', city: 'Mandaluyong', province: 'Metro Manila', street: 'EDSA', lat: 14.5847, lon: 121.0567, aliases: ['Megamall', 'EDSA', 'Ortigas'], importance: 93 },
  { id: 'ph-sm-north', name: 'SM City North EDSA', category: 'mall', barangay: 'Bagong Pag-asa', city: 'Quezon City', province: 'Metro Manila', street: 'North Ave', lat: 14.6565, lon: 121.0305, aliases: ['SM North', 'EDSA', 'QC'], importance: 92 },
  { id: 'ph-trinoma', name: 'TriNoma', category: 'mall', barangay: 'Bagong Pag-asa', city: 'Quezon City', province: 'Metro Manila', street: 'EDSA', lat: 14.6531, lon: 121.0332, aliases: ['Trinoma', 'Ayala Malls', 'QC'], importance: 89 },
  { id: 'ph-glorietta', name: 'Glorietta', category: 'mall', barangay: 'San Lorenzo', city: 'Makati', province: 'Metro Manila', street: 'Ayala Center', lat: 14.5508, lon: 121.0258, aliases: ['Ayala Center', 'Greenbelt'], importance: 90 },
  { id: 'ph-greenbelt', name: 'Greenbelt', category: 'mall', barangay: 'San Lorenzo', city: 'Makati', province: 'Metro Manila', street: 'Legazpi St', lat: 14.5522, lon: 121.0211, aliases: ['Ayala Malls', 'Makati'], importance: 89 },
  { id: 'ph-bgc-high-street', name: 'Bonifacio High Street', category: 'mall', barangay: 'Fort Bonifacio', city: 'Taguig', province: 'Metro Manila', street: '5th Ave', lat: 14.5506, lon: 121.0507, aliases: ['BGC', 'High Street'], importance: 90 },
  { id: 'ph-sm-aura', name: 'SM Aura Premier', category: 'mall', barangay: 'Fort Bonifacio', city: 'Taguig', province: 'Metro Manila', street: 'McKinley Pkwy', lat: 14.5468, lon: 121.0544, aliases: ['BGC', 'SM Aura'], importance: 88 },
  { id: 'ph-robinsons-manila', name: 'Robinsons Place Manila', category: 'mall', barangay: 'Ermita', city: 'Manila', province: 'Metro Manila', street: 'Pedro Gil St', lat: 14.5762, lon: 120.9834, aliases: ['Robinsons Ermita', 'Rob Manila'], importance: 87 },
  { id: 'ph-festival-mall', name: 'Festival Mall Alabang', category: 'mall', barangay: 'Alabang', city: 'Muntinlupa', province: 'Metro Manila', street: 'Filinvest Ave', lat: 14.4173, lon: 121.0405, aliases: ['Festival Alabang'], importance: 85 },
  { id: 'ph-intramuros', name: 'Intramuros', category: 'landmark', barangay: 'Intramuros', city: 'Manila', province: 'Metro Manila', lat: 14.5896, lon: 120.9747, aliases: ['Fort Santiago', 'Walled City'], importance: 92 },
  { id: 'ph-rizal-park', name: 'Rizal Park (Luneta)', category: 'landmark', barangay: 'Ermita', city: 'Manila', province: 'Metro Manila', street: 'Roxas Blvd', lat: 14.5829, lon: 120.9794, aliases: ['Luneta', 'Luneta Park'], importance: 91 },
  { id: 'ph-up-diliman', name: 'University of the Philippines Diliman', category: 'landmark', barangay: 'UP Campus', city: 'Quezon City', province: 'Metro Manila', street: 'Commonwealth Ave', lat: 14.6538, lon: 121.0685, aliases: ['UP', 'UP Diliman', 'QC'], importance: 90 },
  { id: 'ph-ateneo', name: 'Ateneo de Manila University', category: 'landmark', barangay: 'Loyola Heights', city: 'Quezon City', province: 'Metro Manila', street: 'Katipunan Ave', lat: 14.6396, lon: 121.0785, aliases: ['ADMU', 'Katipunan', 'QC'], importance: 88 },
  { id: 'ph-dlsu', name: 'De La Salle University', category: 'landmark', barangay: 'Malate', city: 'Manila', province: 'Metro Manila', street: 'Taft Ave', lat: 14.5648, lon: 120.9932, aliases: ['DLSU', 'La Salle', 'Taft'], importance: 88 },
  { id: 'ph-ust', name: 'University of Santo Tomas', category: 'landmark', barangay: 'Sampaloc', city: 'Manila', province: 'Metro Manila', street: 'España Blvd', lat: 14.6097, lon: 120.9896, aliases: ['UST', 'Espana'], importance: 88 },
  { id: 'ph-naia-t3', name: 'NAIA Terminal 3', category: 'transit', barangay: 'Villamor', city: 'Pasay', province: 'Metro Manila', street: 'Andrews Ave', lat: 14.5205, lon: 121.0138, aliases: ['NAIA', 'Ninoy Aquino International Airport', 'MNL'], importance: 96 },
  { id: 'ph-naia-t1', name: 'NAIA Terminal 1', category: 'transit', barangay: 'Tambo', city: 'Parañaque', province: 'Metro Manila', street: 'Ninoy Aquino Ave', lat: 14.5086, lon: 121.0017, aliases: ['NAIA', 'Airport', 'MNL'], importance: 94 },
  { id: 'ph-pitx', name: 'Parañaque Integrated Terminal Exchange (PITX)', category: 'transit', barangay: 'Tambo', city: 'Parañaque', province: 'Metro Manila', street: 'Kennedy Rd', lat: 14.5105, lon: 120.9912, aliases: ['PITX', 'Bus Terminal'], importance: 92 },
  { id: 'ph-cubao-araneta', name: 'Araneta City Cubao', category: 'transit', barangay: 'Socorro', city: 'Quezon City', province: 'Metro Manila', street: 'Aurora Blvd', lat: 14.6208, lon: 121.0531, aliases: ['Cubao', 'Araneta Coliseum', 'MRT Cubao', 'QC'], importance: 91 },
  { id: 'ph-st-lukes-bgc', name: "St. Luke's Medical Center Global City", category: 'hospital', barangay: 'Fort Bonifacio', city: 'Taguig', province: 'Metro Manila', street: '32nd St', lat: 14.5553, lon: 121.0484, aliases: ['St Lukes BGC', 'Hospital', 'Ospital'], importance: 90 },
  { id: 'ph-makati-med', name: 'Makati Medical Center', category: 'hospital', barangay: 'San Lorenzo', city: 'Makati', province: 'Metro Manila', street: 'Amorsolo St', lat: 14.559, lon: 121.0145, aliases: ['Makati Med', 'MMC', 'Hospital'], importance: 89 },
  { id: 'ph-pgh', name: 'Philippine General Hospital', category: 'hospital', barangay: 'Ermita', city: 'Manila', province: 'Metro Manila', street: 'Taft Ave', lat: 14.5778, lon: 120.9858, aliases: ['PGH', 'UP PGH', 'Hospital'], importance: 90 },
  { id: 'ph-medical-city', name: 'The Medical City Ortigas', category: 'hospital', barangay: 'Ugong', city: 'Pasig', province: 'Metro Manila', street: 'Ortigas Ave', lat: 14.5898, lon: 121.0695, aliases: ['TMC', 'Hospital'], importance: 88 },
  { id: 'ph-petron-edsa', name: 'Petron EDSA Makati', category: 'gas', barangay: 'Dasmariñas', city: 'Makati', province: 'Metro Manila', street: 'EDSA', lat: 14.5444, lon: 121.0226, aliases: ['Petron', 'Gas Station', 'EDSA'], importance: 72 },
  { id: 'ph-shell-bgc', name: 'Shell Bonifacio Global City', category: 'gas', barangay: 'Fort Bonifacio', city: 'Taguig', province: 'Metro Manila', street: '32nd St', lat: 14.5528, lon: 121.0558, aliases: ['Shell', 'Gas Station', 'BGC'], importance: 72 },
  { id: 'ph-mercury-ayala', name: 'Mercury Drug Ayala Makati', category: 'pharmacy', barangay: 'Bel-Air', city: 'Makati', province: 'Metro Manila', street: 'Ayala Ave', lat: 14.5567, lon: 121.0218, aliases: ['Mercury Drug', 'Botika', 'Pharmacy'], importance: 74 },
  { id: 'ph-jollibee-bgc', name: 'Jollibee Bonifacio Stopover', category: 'food', barangay: 'Fort Bonifacio', city: 'Taguig', province: 'Metro Manila', street: '31st St', lat: 14.5542, lon: 121.0467, aliases: ['Jollibee', 'Jabee', 'BGC'], importance: 74 },
  { id: 'ph-711-makati', name: '7-Eleven Ayala Triangle', category: 'convenience', barangay: 'Bel-Air', city: 'Makati', province: 'Metro Manila', street: 'Paseo de Roxas', lat: 14.5572, lon: 121.0235, aliases: ['711', '7-11', 'Convenience Store'], importance: 70 },
  { id: 'ph-bdo-makati', name: 'BDO Corporate Center Makati', category: 'atm', barangay: 'Salcedo Village', city: 'Makati', province: 'Metro Manila', street: 'Makati Ave', lat: 14.5608, lon: 121.0273, aliases: ['BDO', 'ATM', 'Bank'], importance: 75 },

  // --- Greater Manila / CALABARZON / Central & Northern Luzon ---
  { id: 'ph-antipolo', name: 'Antipolo City', category: 'landmark', city: 'Antipolo', province: 'Rizal', lat: 14.5864, lon: 121.1753, aliases: ['Antipolo Cathedral', 'Rizal'], importance: 87 },
  { id: 'ph-bacoor', name: 'Bacoor', category: 'landmark', city: 'Bacoor', province: 'Cavite', lat: 14.4624, lon: 120.9645, aliases: ['Cavite'], importance: 82 },
  { id: 'ph-imus', name: 'Imus', category: 'landmark', city: 'Imus', province: 'Cavite', lat: 14.4297, lon: 120.9367, aliases: ['Cavite'], importance: 81 },
  { id: 'ph-dasmarinas', name: 'Dasmariñas', category: 'landmark', city: 'Dasmariñas', province: 'Cavite', lat: 14.3294, lon: 120.9367, aliases: ['Dasma', 'Cavite'], importance: 83 },
  { id: 'ph-tagaytay', name: 'Tagaytay City', category: 'landmark', city: 'Tagaytay', province: 'Cavite', lat: 14.1153, lon: 120.9621, aliases: ['Taal', 'Cavite', 'Sky Ranch'], importance: 92 },
  { id: 'ph-santa-rosa', name: 'Santa Rosa', category: 'landmark', city: 'Santa Rosa', province: 'Laguna', lat: 14.3122, lon: 121.1114, aliases: ['Sta Rosa', 'Nuvali', 'Laguna'], importance: 86 },
  { id: 'ph-calamba', name: 'Calamba', category: 'landmark', city: 'Calamba', province: 'Laguna', lat: 14.2117, lon: 121.1653, aliases: ['Laguna', 'SLEX'], importance: 85 },
  { id: 'ph-los-banos', name: 'Los Baños', category: 'landmark', city: 'Los Baños', province: 'Laguna', lat: 14.1667, lon: 121.2414, aliases: ['UPLB', 'Elbi', 'Laguna'], importance: 84 },
  { id: 'ph-batangas-city', name: 'Batangas City', category: 'landmark', city: 'Batangas City', province: 'Batangas', lat: 13.7565, lon: 121.0583, aliases: ['Batangas Port', 'RORO'], importance: 86 },
  { id: 'ph-batangas-port', name: 'Batangas International Port', category: 'transit', barangay: 'Santa Clara', city: 'Batangas City', province: 'Batangas', lat: 13.7544, lon: 121.0442, aliases: ['Batangas Pier', 'RORO', 'Ferry'], importance: 86 },
  { id: 'ph-lipa', name: 'Lipa City', category: 'landmark', city: 'Lipa', province: 'Batangas', lat: 13.9411, lon: 121.1631, aliases: ['Batangas'], importance: 83 },
  { id: 'ph-lucena', name: 'Lucena City', category: 'landmark', city: 'Lucena', province: 'Quezon', lat: 13.9372, lon: 121.6172, aliases: ['Quezon'], importance: 82 },
  { id: 'ph-malolos', name: 'Malolos', category: 'landmark', city: 'Malolos', province: 'Bulacan', lat: 14.8433, lon: 120.8114, aliases: ['Bulacan'], importance: 83 },
  { id: 'ph-san-fernando-pampanga', name: 'San Fernando', category: 'landmark', city: 'San Fernando', province: 'Pampanga', lat: 15.0286, lon: 120.6898, aliases: ['Pampanga', 'NLEX'], importance: 85 },
  { id: 'ph-angeles-clark', name: 'Clark / Angeles City', category: 'landmark', city: 'Angeles', province: 'Pampanga', lat: 15.145, lon: 120.5887, aliases: ['Clark', 'Pampanga'], importance: 88 },
  { id: 'ph-clark-airport', name: 'Clark International Airport (CRK)', category: 'transit', city: 'Mabalacat', province: 'Pampanga', lat: 15.1859, lon: 120.5603, aliases: ['CRK', 'Clark Airport'], importance: 90 },
  { id: 'ph-subic', name: 'Subic Bay Freeport Zone', category: 'landmark', city: 'Olongapo', province: 'Zambales', lat: 14.8224, lon: 120.2828, aliases: ['SBFZ', 'Olongapo', 'SCTEX'], importance: 87 },
  { id: 'ph-tarlac', name: 'Tarlac City', category: 'landmark', city: 'Tarlac City', province: 'Tarlac', lat: 15.4802, lon: 120.5979, aliases: ['TPLEX', 'SCTEX'], importance: 82 },
  { id: 'ph-baguio', name: 'Baguio City', category: 'landmark', city: 'Baguio', province: 'Benguet', lat: 16.4023, lon: 120.596, aliases: ['Burnham Park', 'Session Road', 'Summer Capital'], importance: 94 },
  { id: 'ph-san-juan-la-union', name: 'San Juan, La Union (Elyu)', category: 'landmark', barangay: 'Urbiztondo', city: 'San Juan', province: 'La Union', lat: 16.6596, lon: 120.3204, aliases: ['Elyu', 'Urbiztondo', 'La Union'], importance: 86 },
  { id: 'ph-vigan', name: 'Vigan City', category: 'landmark', city: 'Vigan', province: 'Ilocos Sur', lat: 17.5747, lon: 120.3869, aliases: ['Calle Crisologo', 'Ilocos Sur'], importance: 86 },
  { id: 'ph-laoag', name: 'Laoag City', category: 'landmark', city: 'Laoag', province: 'Ilocos Norte', lat: 18.1987, lon: 120.5936, aliases: ['Ilocos Norte'], importance: 83 },
  { id: 'ph-tuguegarao', name: 'Tuguegarao City', category: 'landmark', city: 'Tuguegarao', province: 'Cagayan', lat: 17.6132, lon: 121.727, aliases: ['Cagayan Valley'], importance: 82 },
  { id: 'ph-naga', name: 'Naga City', category: 'landmark', city: 'Naga', province: 'Camarines Sur', lat: 13.6218, lon: 123.1948, aliases: ['CamSur', 'Bicol'], importance: 85 },
  { id: 'ph-legazpi', name: 'Legazpi City', category: 'landmark', city: 'Legazpi', province: 'Albay', lat: 13.1391, lon: 123.7438, aliases: ['Mayon', 'Albay', 'Bicol'], importance: 88 },
  { id: 'ph-puerto-princesa', name: 'Puerto Princesa City', category: 'landmark', city: 'Puerto Princesa', province: 'Palawan', lat: 9.7392, lon: 118.7353, aliases: ['Palawan', 'PPS'], importance: 89 },
  { id: 'ph-el-nido', name: 'El Nido', category: 'landmark', city: 'El Nido', province: 'Palawan', lat: 11.1949, lon: 119.4013, aliases: ['Palawan'], importance: 88 },

  // --- Visayas ---
  { id: 'ph-cebu-city', name: 'Cebu City', category: 'landmark', city: 'Cebu City', province: 'Cebu', lat: 10.3157, lon: 123.8854, aliases: ['Cebu', 'IT Park', 'Fuente Osmena'], importance: 96 },
  { id: 'ph-cebu-it-park', name: 'Cebu IT Park', category: 'landmark', barangay: 'Apas', city: 'Cebu City', province: 'Cebu', lat: 10.3304, lon: 123.9064, aliases: ['IT Park', 'Cebu'], importance: 88 },
  { id: 'ph-sm-seaside-cebu', name: 'SM Seaside City Cebu', category: 'mall', barangay: 'Mambaling', city: 'Cebu City', province: 'Cebu', street: 'SRP', lat: 10.2817, lon: 123.8805, aliases: ['SM Seaside', 'SRP', 'CCLEX'], importance: 89 },
  { id: 'ph-ayala-cebu', name: 'Ayala Center Cebu', category: 'mall', barangay: 'Luz', city: 'Cebu City', province: 'Cebu', lat: 10.3173, lon: 123.9058, aliases: ['Ayala Cebu', 'Cebu Business Park'], importance: 88 },
  { id: 'ph-mcia', name: 'Mactan-Cebu International Airport (CEB)', category: 'transit', barangay: 'Ibo', city: 'Lapu-Lapu', province: 'Cebu', lat: 10.3075, lon: 123.9794, aliases: ['MCIA', 'CEB', 'Cebu Airport'], importance: 93 },
  { id: 'ph-mandaue', name: 'Mandaue City', category: 'landmark', city: 'Mandaue', province: 'Cebu', lat: 10.3236, lon: 123.9223, aliases: ['Cebu'], importance: 84 },
  { id: 'ph-chong-hua-cebu', name: 'Chong Hua Hospital Cebu', category: 'hospital', barangay: 'Capitol Site', city: 'Cebu City', province: 'Cebu', lat: 10.3114, lon: 123.8919, aliases: ['Chong Hua', 'Hospital'], importance: 84 },
  { id: 'ph-iloilo', name: 'Iloilo City', category: 'landmark', city: 'Iloilo City', province: 'Iloilo', lat: 10.7202, lon: 122.5621, aliases: ['Iloilo', 'Panay'], importance: 90 },
  { id: 'ph-bacolod', name: 'Bacolod City', category: 'landmark', city: 'Bacolod', province: 'Negros Occidental', lat: 10.6765, lon: 122.9509, aliases: ['City of Smiles', 'Negros'], importance: 89 },
  { id: 'ph-boracay', name: 'Boracay (Malay, Aklan)', category: 'landmark', barangay: 'Balabag', city: 'Malay', province: 'Aklan', lat: 11.9674, lon: 121.9248, aliases: ['Caticlan', 'Aklan', 'White Beach'], importance: 91 },
  { id: 'ph-dumaguete', name: 'Dumaguete City', category: 'landmark', city: 'Dumaguete', province: 'Negros Oriental', lat: 9.3068, lon: 123.3054, aliases: ['Silliman', 'Negros Oriental'], importance: 86 },
  { id: 'ph-tagbilaran', name: 'Tagbilaran City', category: 'landmark', city: 'Tagbilaran', province: 'Bohol', lat: 9.65, lon: 123.8533, aliases: ['Bohol', 'Panglao'], importance: 86 },
  { id: 'ph-tacloban', name: 'Tacloban City', category: 'landmark', city: 'Tacloban', province: 'Leyte', lat: 11.2447, lon: 125.0038, aliases: ['Leyte', 'San Juanico'], importance: 86 },
  { id: 'ph-ormoc', name: 'Ormoc City', category: 'landmark', city: 'Ormoc', province: 'Leyte', lat: 11.005, lon: 124.6075, aliases: ['Leyte'], importance: 81 },
  { id: 'ph-roxas', name: 'Roxas City', category: 'landmark', city: 'Roxas', province: 'Capiz', lat: 11.5853, lon: 122.7511, aliases: ['Capiz'], importance: 80 },

  // --- Mindanao ---
  { id: 'ph-davao', name: 'Davao City', category: 'landmark', city: 'Davao City', province: 'Davao del Sur', lat: 7.1907, lon: 125.4553, aliases: ['Davao', 'DVO'], importance: 95 },
  { id: 'ph-davao-airport', name: 'Francisco Bangoy International Airport (DVO)', category: 'transit', barangay: 'Sasa', city: 'Davao City', province: 'Davao del Sur', lat: 7.1255, lon: 125.6458, aliases: ['DVO', 'Davao Airport'], importance: 90 },
  { id: 'ph-sm-lanang', name: 'SM Lanang Premier', category: 'mall', barangay: 'San Antonio', city: 'Davao City', province: 'Davao del Sur', street: 'J.P. Laurel Ave', lat: 7.0987, lon: 125.6317, aliases: ['SM Lanang', 'Davao'], importance: 85 },
  { id: 'ph-abreeza', name: 'Abreeza Mall Davao', category: 'mall', barangay: 'Bajada', city: 'Davao City', province: 'Davao del Sur', street: 'J.P. Laurel Ave', lat: 7.0914, lon: 125.611, aliases: ['Ayala Abreeza', 'Davao'], importance: 84 },
  { id: 'ph-cdo', name: 'Cagayan de Oro City', category: 'landmark', city: 'Cagayan de Oro', province: 'Misamis Oriental', lat: 8.4542, lon: 124.6319, aliases: ['CDO', 'Cagayan de Oro'], importance: 91 },
  { id: 'ph-zamboanga', name: 'Zamboanga City', category: 'landmark', city: 'Zamboanga City', province: 'Zamboanga del Sur', lat: 6.9214, lon: 122.079, aliases: ['Zamboanga'], importance: 87 },
  { id: 'ph-gensan', name: 'General Santos City', category: 'landmark', city: 'General Santos', province: 'South Cotabato', lat: 6.1164, lon: 125.1716, aliases: ['GenSan', 'South Cotabato'], importance: 87 },
  { id: 'ph-butuan', name: 'Butuan City', category: 'landmark', city: 'Butuan', province: 'Agusan del Norte', lat: 8.9475, lon: 125.5406, aliases: ['Caraga'], importance: 83 },
  { id: 'ph-iligan', name: 'Iligan City', category: 'landmark', city: 'Iligan', province: 'Lanao del Norte', lat: 8.228, lon: 124.2452, aliases: ['Maria Cristina Falls'], importance: 82 },
  { id: 'ph-cotabato', name: 'Cotabato City', category: 'landmark', city: 'Cotabato City', province: 'Maguindanao del Norte', lat: 7.2236, lon: 124.2464, aliases: ['BARMM'], importance: 82 },
  { id: 'ph-siargao', name: 'General Luna, Siargao', category: 'landmark', barangay: 'Catangnan', city: 'General Luna', province: 'Surigao del Norte', lat: 9.7894, lon: 126.156, aliases: ['Siargao', 'Cloud 9'], importance: 89 },
  { id: 'ph-surigao', name: 'Surigao City', category: 'landmark', city: 'Surigao City', province: 'Surigao del Norte', lat: 9.789, lon: 125.495, aliases: ['Surigao'], importance: 81 },
  { id: 'ph-tagum', name: 'Tagum City', category: 'landmark', city: 'Tagum', province: 'Davao del Norte', lat: 7.4478, lon: 125.8078, aliases: ['Davao del Norte'], importance: 81 },
];

interface IndexedBuiltinPlace {
  place: PlaceResult;
  importance: number;
  searchText: string;
}

function buildSubtitle(seed: BuiltinSeed): string {
  return [seed.street, seed.barangay ? `Brgy. ${seed.barangay}` : undefined, seed.city, seed.province]
    .filter(Boolean)
    .join(', ');
}

export const PH_BUILTIN_INDEX: IndexedBuiltinPlace[] = RAW_SEEDS.map((seed) => {
  const place: PlaceResult = {
    id: seed.id,
    name: seed.name,
    subtitle: buildSubtitle(seed),
    category: seed.category,
    barangay: seed.barangay,
    city: seed.city,
    province: seed.province,
    street: seed.street,
    lat: seed.lat,
    lon: seed.lon,
    plusCode: encodePlusCode(seed.lat, seed.lon),
  };
  const searchText = foldDiacritics(
    [
      seed.name,
      seed.barangay ?? '',
      seed.city,
      seed.province,
      seed.street ?? '',
      seed.category,
      ...(seed.aliases ?? []),
    ].join(' ')
  ).toLowerCase();

  return { place, importance: seed.importance, searchText };
});

function fastDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function searchBuiltinPlaces(
  rawQuery: string,
  cameraCenter?: LngLat,
  limit = 20
): PlaceResult[] {
  const refLat = cameraCenter ? cameraCenter[1] : 14.5547;
  const refLon = cameraCenter ? cameraCenter[0] : 121.0244;

  const direct = parseDirectGeoQuery(rawQuery, refLat, refLon);
  if (direct) {
    const rev = reverseGeocodeBuiltin(direct.lat, direct.lon);
    return [
      {
        ...rev,
        id: `${direct.kind}:${direct.lat.toFixed(6)},${direct.lon.toFixed(6)}`,
        name: direct.kind === 'plus_code' ? `Plus Code ${direct.label}` : direct.label,
        isDroppedPin: true,
      },
    ];
  }

  const { tokens, expandedTokens, cleaned, expanded } = normalizePhQuery(rawQuery);
  if (!cleaned) {
    return PH_BUILTIN_INDEX.slice(0, limit).map(({ place }) => ({
      ...place,
      distanceMeters: cameraCenter
        ? Math.round(fastDistanceMeters(refLat, refLon, place.lat, place.lon))
        : undefined,
    }));
  }

  const scored: { place: PlaceResult; score: number }[] = [];

  for (const item of PH_BUILTIN_INDEX) {
    const matchesRaw = tokens.every((t) => item.searchText.includes(t));
    const matchesExpanded =
      expandedTokens.length > 0 && expandedTokens.every((t) => item.searchText.includes(t));

    if (!matchesRaw && !matchesExpanded) continue;

    const lowerName = foldDiacritics(item.place.name).toLowerCase();
    let score = item.importance;
    if (lowerName === cleaned || lowerName === expanded) score += 80;
    else if (lowerName.startsWith(cleaned) || lowerName.startsWith(expanded)) score += 45;
    else if (lowerName.includes(cleaned) || lowerName.includes(expanded)) score += 20;

    let distanceMeters: number | undefined;
    if (cameraCenter) {
      distanceMeters = Math.round(fastDistanceMeters(refLat, refLon, item.place.lat, item.place.lon));
      // Mild proximity boost within 50 km
      score += Math.max(0, 25 - distanceMeters / 2000);
    }

    scored.push({
      place: { ...item.place, distanceMeters },
      score,
    });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.place);
}

export function searchBuiltinNearbyCategory(
  category: PlaceCategory,
  bounds: BoundingBox | undefined,
  center: LngLat,
  limit = 20
): PlaceResult[] {
  const [centerLon, centerLat] = center;
  const matches = PH_BUILTIN_INDEX.filter(({ place }) => {
    if (place.category !== category) return false;
    if (!bounds) return true;
    const [minLon, minLat, maxLon, maxLat] = bounds;
    return place.lon >= minLon && place.lon <= maxLon && place.lat >= minLat && place.lat <= maxLat;
  });

  // If bounding box is zoomed in too tightly with 0 built-in matches, return closest PH matches for that category
  const pool =
    matches.length > 0
      ? matches
      : PH_BUILTIN_INDEX.filter(({ place }) => place.category === category);

  return pool
    .map(({ place }) => ({
      ...place,
      distanceMeters: Math.round(fastDistanceMeters(centerLat, centerLon, place.lat, place.lon)),
    }))
    .sort((a, b) => (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0))
    .slice(0, limit);
}

export function reverseGeocodeBuiltin(lat: number, lon: number): PlaceResult {
  let nearest = PH_BUILTIN_INDEX[0];
  let bestDist = Infinity;

  for (const item of PH_BUILTIN_INDEX) {
    const d = fastDistanceMeters(lat, lon, item.place.lat, item.place.lon);
    if (d < bestDist) {
      bestDist = d;
      nearest = item;
    }
  }

  const plusCode = encodePlusCode(lat, lon);
  const nearCity = nearest.place.city ?? nearest.place.name;
  const province = nearest.place.province ?? 'Philippines';

  if (bestDist <= 120) {
    return {
      ...nearest.place,
      lat,
      lon,
      plusCode,
      distanceMeters: Math.round(bestDist),
      isDroppedPin: true,
    };
  }

  return {
    id: `pin:${lat.toFixed(6)},${lon.toFixed(6)}`,
    name: `Near ${nearCity}`,
    subtitle: `${nearCity}, ${province} · ${plusCode}`,
    category: 'other',
    city: nearCity,
    province,
    lat,
    lon,
    plusCode,
    distanceMeters: Math.round(bestDist),
    isDroppedPin: true,
  };
}
