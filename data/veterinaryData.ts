import type { VeterinaryContact } from '../types.ts';

export const ALL_VETERINARY_CONTACTS: Omit<VeterinaryContact, 'mapsLink'>[] = [
  // Tamil Nadu (Chennai & Near IIT Madras)
  {
    name: 'Blue Cross of India (Guindy)',
    address: '72, Velachery Road, Guindy, Chennai, Tamil Nadu 600032 (Directly adjacent to IIT Madras)',
    phone: '044-22354985 / 044-22300666',
  },
  {
    name: 'Besant Memorial Animal Dispensary (BMAD)',
    address: '11, Kalakshetra Road, Besant Nagar, Chennai, Tamil Nadu 600090 (Near IIT Madras/Adyar)',
    phone: '+91 94450 70755',
  },
  {
    name: 'Government Veterinary Hospital (Adyar)',
    address: 'Kasturiba Nagar, 3rd Cross Street, Adyar, Chennai, Tamil Nadu 600020',
    phone: '044-24422204',
  },
  {
    name: 'Sanchu Animal Hospital (Adyar)',
    address: 'New No. 19, Old No. 9, 3rd Avenue, Indira Nagar, Adyar, Chennai, Tamil Nadu 600020',
    phone: '+91 94451 77777',
  },
  {
    name: 'People For Animals (PFA Chennai)',
    address: 'Besant Nagar, Chennai, Tamil Nadu 600090',
    phone: '044-24918231',
  },

  // Andhra Pradesh
  {
    name: 'NTR Veterinary Super Specialty Hospital',
    address: 'Bunder Road, Near Vijaya Dairy Parlour, Punammathota, Labbipet, Vijayawada, AP 520010',
    phone: 'N/A',
  },
  {
    name: 'Prathyusha Pet Clinic',
    address: 'Indira Gandhi Municipal Stadium Complex, Labbipet, Vijayawada, AP 520010',
    phone: 'N/A',
  },
  {
    name: 'Bluewings Pet Clinic',
    address: 'Veterinary Colony, Road Number 2, Vijayawada, AP 520008',
    phone: 'N/A',
  },
  {
    name: 'K-Petz Hospital (24-hour)',
    address: 'Gunadala Poranki, Vijayawada, AP',
    phone: 'N/A',
  },
  {
    name: 'Care Well Dog Clinic',
    address: 'Vijayawada, AP',
    phone: 'N/A',
  },
  {
    name: 'Veterinary Hospital, Guntur',
    address: '89, Old Bank St, Kothapeta, Guntur, AP 522001',
    phone: 'N/A',
  },
  {
    name: 'Pet Care Clinic, Visakhapatnam',
    address: 'Banker Street, Opp Nr Function Hall, Murali Nagar, Visakhapatnam, AP 530007',
    phone: 'N/A',
  },
  {
    name: 'State Institute of Animal Health (SIAH)',
    address: 'Tanuku, West Godavari, AP',
    phone: 'N/A',
  },

  // Telangana
  {
    name: 'Animal Warriors Conservation Society (AWCS Hyderabad)',
    address: 'Hyderabad, Telangana',
    phone: 'Contact via Facebook',
  },
  {
    name: 'AASRA Pets',
    address: 'Bowrampet, Hyderabad, Telangana',
    phone: 'Visit weaasra.org',
  },
  {
    name: 'Humane World For Animals (NGO)',
    address: 'Hyderabad, Telangana',
    phone: 'N/A',
  },
  {
    name: 'BREATH Animal Rescue Home',
    address: 'Hyderabad, Telangana',
    phone: 'N/A',
  },

  // Delhi (NCR)
  {
    name: 'PETA India (Delhi Office)',
    address: 'Delhi, NCR',
    phone: 'www.petaindia.com',
  },
  {
    name: 'Delhi Govt. Veterinary Hospital, Rohini',
    address: 'Rohini, Delhi',
    phone: 'Contact MCD',
  },
  {
    name: 'Delhi Govt. Veterinary Hospital, Timarpur',
    address: 'Timarpur, Delhi',
    phone: 'Contact MCD',
  },
  {
    name: 'Delhi Govt. Veterinary Hospital, Dwarka',
    address: 'Dwarka, Delhi',
    phone: 'Contact MCD',
  },
  {
    name: 'Delhi Govt. Veterinary Hospital, Tughlakabad',
    address: 'Tughlakabad, Delhi',
    phone: 'Contact MCD',
  },
  {
    name: 'Delhi Govt. Veterinary Hospital, Usmanpur',
    address: 'Usmanpur, Delhi',
    phone: 'Contact MCD',
  },
   {
    name: 'Delhi Govt. Veterinary Hospital, Bijwasan',
    address: 'Bijwasan, Delhi',
    phone: 'Contact MCD',
  },
];
