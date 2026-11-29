import type {
  CompanySize,
  CompanyType,
  ExperienceLevel,
  JobSector,
  JobType,
  SalaryPeriod,
  WorkMode,
} from '@jobsetu/shared';

/**
 * DEVELOPMENT FIXTURES ONLY.
 * All companies are fictional and every apply link points at the reserved `example.com` domain,
 * so nothing here can be mistaken for a real vacancy. The seed script refuses to run in production.
 */

export const CATEGORIES = [
  { name: 'Software Development', slug: 'software-development', icon: 'Code2' },
  { name: 'Data & Analytics', slug: 'data-analytics', icon: 'BarChart3' },
  { name: 'Design', slug: 'design', icon: 'Palette' },
  { name: 'Sales & Business Development', slug: 'sales', icon: 'TrendingUp' },
  { name: 'Marketing', slug: 'marketing', icon: 'Megaphone' },
  { name: 'Finance & Accounting', slug: 'finance', icon: 'IndianRupee' },
  { name: 'Banking', slug: 'banking', icon: 'Landmark' },
  { name: 'Customer Support', slug: 'customer-support', icon: 'Headphones' },
  { name: 'Engineering (Core)', slug: 'core-engineering', icon: 'Wrench' },
  { name: 'Healthcare', slug: 'healthcare', icon: 'HeartPulse' },
  { name: 'Teaching', slug: 'teaching', icon: 'GraduationCap' },
  { name: 'Operations & Logistics', slug: 'operations', icon: 'Truck' },
  { name: 'Human Resources', slug: 'human-resources', icon: 'Users' },
  { name: 'Administration', slug: 'administration', icon: 'Building2' },
].map((c, i) => ({ ...c, order: i }));

export const LOCATIONS = [
  { name: 'Bengaluru', slug: 'bengaluru', state: 'Karnataka', isPopular: true },
  { name: 'Hyderabad', slug: 'hyderabad', state: 'Telangana', isPopular: true },
  { name: 'Pune', slug: 'pune', state: 'Maharashtra', isPopular: true },
  { name: 'Mumbai', slug: 'mumbai', state: 'Maharashtra', isPopular: true },
  { name: 'Chennai', slug: 'chennai', state: 'Tamil Nadu', isPopular: true },
  { name: 'Delhi NCR', slug: 'delhi-ncr', state: 'Delhi', isPopular: true },
  { name: 'Noida', slug: 'noida', state: 'Uttar Pradesh', isPopular: false },
  { name: 'Gurugram', slug: 'gurugram', state: 'Haryana', isPopular: false },
  { name: 'Kolkata', slug: 'kolkata', state: 'West Bengal', isPopular: true },
  { name: 'Ahmedabad', slug: 'ahmedabad', state: 'Gujarat', isPopular: false },
  { name: 'Jaipur', slug: 'jaipur', state: 'Rajasthan', isPopular: false },
  { name: 'Lucknow', slug: 'lucknow', state: 'Uttar Pradesh', isPopular: false },
  { name: 'Kochi', slug: 'kochi', state: 'Kerala', isPopular: false },
  { name: 'Bhubaneswar', slug: 'bhubaneswar', state: 'Odisha', isPopular: false },
  { name: 'Remote', slug: 'remote', state: null, type: 'remote' as const, isPopular: true },
  { name: 'Pan India', slug: 'pan-india', state: null, type: 'country' as const, isPopular: false },
].map((l, i) => ({ type: 'city' as const, ...l, order: i }));

export const SKILLS = [
  'JavaScript', 'TypeScript', 'React', 'Node.js', 'Java', 'Spring Boot', 'Python', 'Django',
  'SQL', 'MongoDB', 'AWS', 'Docker', 'Kubernetes', 'Excel', 'Power BI', 'Tableau',
  'Figma', 'Communication', 'Tally', 'GST', 'AutoCAD', 'Salesforce', 'SEO', 'Content Writing',
  'Customer Service', 'Android', 'Flutter', 'Go', 'Machine Learning', 'Accounting',
];

export interface SeedCompany {
  name: string;
  slug: string;
  type: CompanyType;
  size: CompanySize;
  industry: string;
  headquarters: string;
  foundedYear: number;
  description: string;
  isVerified: boolean;
}

export const COMPANIES: SeedCompany[] = [
  { name: 'Nimbus Analytics', slug: 'nimbus-analytics', type: 'startup', size: '51-200', industry: 'Data & AI', headquarters: 'Bengaluru', foundedYear: 2018, isVerified: true, description: 'Fictional analytics startup used for development data. Builds forecasting dashboards for retail chains.' },
  { name: 'Indus Cloud Systems', slug: 'indus-cloud-systems', type: 'mnc', size: '5001+', industry: 'IT Services', headquarters: 'Hyderabad', foundedYear: 1998, isVerified: true, description: 'Fictional multinational IT services company used for development data.' },
  { name: 'Kaveri Fintech', slug: 'kaveri-fintech', type: 'startup', size: '201-1000', industry: 'Fintech', headquarters: 'Pune', foundedYear: 2016, isVerified: true, description: 'Fictional digital payments company used for development data.' },
  { name: 'Saffron Retail Labs', slug: 'saffron-retail-labs', type: 'private', size: '1001-5000', industry: 'Retail', headquarters: 'Mumbai', foundedYear: 2009, isVerified: false, description: 'Fictional omnichannel retailer used for development data.' },
  { name: 'Ganga Power Corporation', slug: 'ganga-power-corporation', type: 'psu', size: '5001+', industry: 'Energy', headquarters: 'Delhi NCR', foundedYear: 1975, isVerified: true, description: 'Fictional public-sector power utility used for development data.' },
  { name: 'Demo State Public Service Board', slug: 'demo-state-public-service-board', type: 'government', size: '201-1000', industry: 'Government', headquarters: 'Lucknow', foundedYear: 1952, isVerified: true, description: 'Fictional state recruitment board used for development data. Not a real government body.' },
  { name: 'Lotus Health Foundation', slug: 'lotus-health-foundation', type: 'ngo', size: '51-200', industry: 'Healthcare', headquarters: 'Kolkata', foundedYear: 2005, isVerified: false, description: 'Fictional non-profit running rural health clinics, used for development data.' },
  { name: 'PixelForge Studios', slug: 'pixelforge-studios', type: 'startup', size: '11-50', industry: 'Design & Media', headquarters: 'Bengaluru', foundedYear: 2020, isVerified: false, description: 'Fictional product design studio used for development data.' },
  { name: 'Deccan Logistics', slug: 'deccan-logistics', type: 'private', size: '1001-5000', industry: 'Logistics', headquarters: 'Chennai', foundedYear: 2001, isVerified: true, description: 'Fictional logistics and warehousing company used for development data.' },
  { name: 'Aravalli Engineering Works', slug: 'aravalli-engineering-works', type: 'private', size: '201-1000', industry: 'Manufacturing', headquarters: 'Jaipur', foundedYear: 1989, isVerified: false, description: 'Fictional manufacturing firm used for development data.' },
];

export interface SeedJob {
  title: string;
  company: string;
  category: string;
  locations: string[];
  skills: string[];
  jobType: JobType;
  workMode: WorkMode;
  experienceLevel: ExperienceLevel;
  experience: [number, number | null];
  sector: JobSector;
  salary?: [number | null, number | null, SalaryPeriod];
  batches?: number[];
  postedDaysAgo: number;
  deadlineInDays: number | null;
  isFeatured?: boolean;
  isUrgent?: boolean;
  drive?: { inDays: number; venue: string };
  government?: {
    department: string;
    advertisementNumber: string;
    totalVacancies: number;
    applicationFee: string;
    ageLimit: string;
    selectionProcess: string[];
  };
  openings?: number;
  applyEmail?: boolean;
  tags?: string[];
}

const year = new Date().getFullYear();

export const JOBS: SeedJob[] = [
  { title: 'Graduate Engineer Trainee – Software', company: 'indus-cloud-systems', category: 'software-development', locations: ['bengaluru', 'hyderabad', 'pune'], skills: ['Java', 'SQL', 'Communication'], jobType: 'full_time', workMode: 'onsite', experienceLevel: 'fresher', experience: [0, 0], sector: 'mnc', salary: [350000, 450000, 'year'], batches: [year - 1, year], postedDaysAgo: 1, deadlineInDays: 20, isFeatured: true, openings: 500, tags: ['mass hiring', 'freshers'] },
  { title: 'Frontend Developer (React)', company: 'nimbus-analytics', category: 'software-development', locations: ['bengaluru'], skills: ['React', 'TypeScript', 'JavaScript'], jobType: 'full_time', workMode: 'hybrid', experienceLevel: 'entry', experience: [1, 3], sector: 'startup', salary: [800000, 1400000, 'year'], postedDaysAgo: 2, deadlineInDays: 30, isFeatured: true, tags: ['react', 'frontend'] },
  { title: 'Backend Engineer – Payments', company: 'kaveri-fintech', category: 'software-development', locations: ['pune', 'remote'], skills: ['Node.js', 'TypeScript', 'MongoDB', 'AWS'], jobType: 'full_time', workMode: 'remote', experienceLevel: 'mid', experience: [3, 6], sector: 'startup', salary: [1800000, 3000000, 'year'], postedDaysAgo: 3, deadlineInDays: 25, tags: ['backend', 'fintech'] },
  { title: 'Data Analyst Intern', company: 'nimbus-analytics', category: 'data-analytics', locations: ['bengaluru', 'remote'], skills: ['SQL', 'Excel', 'Power BI'], jobType: 'internship', workMode: 'remote', experienceLevel: 'fresher', experience: [0, 0], sector: 'startup', salary: [20000, 25000, 'month'], batches: [year, year + 1], postedDaysAgo: 0, deadlineInDays: 10, isUrgent: true, tags: ['internship', 'stipend'] },
  { title: 'Junior Accountant', company: 'saffron-retail-labs', category: 'finance', locations: ['mumbai'], skills: ['Tally', 'GST', 'Accounting', 'Excel'], jobType: 'full_time', workMode: 'onsite', experienceLevel: 'entry', experience: [0, 2], sector: 'private', salary: [300000, 420000, 'year'], postedDaysAgo: 4, deadlineInDays: 21 },
  { title: 'Assistant Engineer (Electrical)', company: 'ganga-power-corporation', category: 'core-engineering', locations: ['pan-india'], skills: ['AutoCAD'], jobType: 'full_time', workMode: 'onsite', experienceLevel: 'fresher', experience: [0, 0], sector: 'psu', salary: [40000, 140000, 'month'], postedDaysAgo: 5, deadlineInDays: 28, isFeatured: true, government: { department: 'Ganga Power Corporation (fictional)', advertisementNumber: 'GPC/REC/01/DEMO', totalVacancies: 120, applicationFee: '₹500 (General/OBC); exempt for SC/ST/PwBD', ageLimit: '18–27 years (relaxation as per rules)', selectionProcess: ['Computer-based test', 'Group discussion', 'Interview', 'Medical examination'] }, tags: ['psu', 'gate'] },
  { title: 'Junior Clerk', company: 'demo-state-public-service-board', category: 'administration', locations: ['lucknow', 'pan-india'], skills: ['Excel', 'Communication'], jobType: 'full_time', workMode: 'onsite', experienceLevel: 'fresher', experience: [0, 0], sector: 'government', salary: [25500, 81100, 'month'], postedDaysAgo: 6, deadlineInDays: 35, government: { department: 'Revenue Department, Demo State (fictional)', advertisementNumber: 'DSPSB/2/DEMO', totalVacancies: 850, applicationFee: '₹100 (General); ₹40 (reserved categories)', ageLimit: '18–40 years', selectionProcess: ['Written examination', 'Typing test', 'Document verification'] }, tags: ['sarkari', 'clerk'] },
  { title: 'Product Designer', company: 'pixelforge-studios', category: 'design', locations: ['bengaluru', 'remote'], skills: ['Figma'], jobType: 'full_time', workMode: 'remote', experienceLevel: 'mid', experience: [2, 5], sector: 'startup', salary: [1200000, 2000000, 'year'], postedDaysAgo: 2, deadlineInDays: null, tags: ['ui', 'ux'] },
  { title: 'UI/UX Design Intern', company: 'pixelforge-studios', category: 'design', locations: ['remote'], skills: ['Figma'], jobType: 'internship', workMode: 'remote', experienceLevel: 'fresher', experience: [0, 0], sector: 'startup', salary: [15000, 15000, 'month'], batches: [year, year + 1], postedDaysAgo: 1, deadlineInDays: 14 },
  { title: 'Customer Support Associate (Hindi & English)', company: 'kaveri-fintech', category: 'customer-support', locations: ['noida', 'gurugram'], skills: ['Customer Service', 'Communication'], jobType: 'full_time', workMode: 'onsite', experienceLevel: 'fresher', experience: [0, 1], sector: 'startup', salary: [240000, 300000, 'year'], postedDaysAgo: 3, deadlineInDays: 12, drive: { inDays: 7, venue: 'Sector 62, Noida (fictional walk-in venue)' }, openings: 60, tags: ['walk-in', 'bpo'] },
  { title: 'Business Development Executive', company: 'saffron-retail-labs', category: 'sales', locations: ['ahmedabad', 'jaipur'], skills: ['Communication', 'Salesforce'], jobType: 'full_time', workMode: 'onsite', experienceLevel: 'entry', experience: [0, 2], sector: 'private', salary: [300000, 500000, 'year'], postedDaysAgo: 8, deadlineInDays: 22 },
  { title: 'Warehouse Operations Trainee', company: 'deccan-logistics', category: 'operations', locations: ['chennai', 'kochi'], skills: ['Excel'], jobType: 'apprenticeship', workMode: 'onsite', experienceLevel: 'fresher', experience: [0, 0], sector: 'private', salary: [12000, 15000, 'month'], batches: [year - 1, year], postedDaysAgo: 4, deadlineInDays: 18, drive: { inDays: 10, venue: 'Guindy Industrial Estate, Chennai (fictional venue)' }, openings: 40 },
  { title: 'Staff Nurse', company: 'lotus-health-foundation', category: 'healthcare', locations: ['kolkata', 'bhubaneswar'], skills: ['Communication'], jobType: 'full_time', workMode: 'onsite', experienceLevel: 'entry', experience: [0, 3], sector: 'ngo', salary: [22000, 30000, 'month'], postedDaysAgo: 9, deadlineInDays: 20, applyEmail: true },
  { title: 'Senior DevOps Engineer', company: 'indus-cloud-systems', category: 'software-development', locations: ['hyderabad', 'chennai'], skills: ['Kubernetes', 'Docker', 'AWS', 'Go'], jobType: 'full_time', workMode: 'hybrid', experienceLevel: 'senior', experience: [6, 10], sector: 'mnc', salary: [3000000, 4500000, 'year'], postedDaysAgo: 5, deadlineInDays: 30, tags: ['devops', 'cloud'] },
  { title: 'Machine Learning Engineer', company: 'nimbus-analytics', category: 'data-analytics', locations: ['bengaluru'], skills: ['Python', 'Machine Learning', 'SQL'], jobType: 'full_time', workMode: 'hybrid', experienceLevel: 'mid', experience: [2, 5], sector: 'startup', salary: [null, null, 'year'], postedDaysAgo: 6, deadlineInDays: 40 },
  { title: 'Android Developer (Flutter)', company: 'kaveri-fintech', category: 'software-development', locations: ['pune'], skills: ['Flutter', 'Android'], jobType: 'full_time', workMode: 'onsite', experienceLevel: 'entry', experience: [1, 3], sector: 'startup', salary: [700000, 1100000, 'year'], postedDaysAgo: 10, deadlineInDays: 15 },
  { title: 'Digital Marketing Executive', company: 'saffron-retail-labs', category: 'marketing', locations: ['mumbai', 'remote'], skills: ['SEO', 'Content Writing'], jobType: 'full_time', workMode: 'hybrid', experienceLevel: 'entry', experience: [1, 2], sector: 'private', salary: [400000, 600000, 'year'], postedDaysAgo: 12, deadlineInDays: 20 },
  { title: 'Content Writer (Part-time)', company: 'pixelforge-studios', category: 'marketing', locations: ['remote'], skills: ['Content Writing', 'SEO'], jobType: 'part_time', workMode: 'remote', experienceLevel: 'fresher', experience: [0, 1], sector: 'startup', salary: [500, 800, 'hour'], postedDaysAgo: 2, deadlineInDays: null },
  { title: 'Mechanical Design Engineer', company: 'aravalli-engineering-works', category: 'core-engineering', locations: ['jaipur'], skills: ['AutoCAD'], jobType: 'full_time', workMode: 'onsite', experienceLevel: 'mid', experience: [3, 7], sector: 'private', salary: [600000, 900000, 'year'], postedDaysAgo: 7, deadlineInDays: 25 },
  { title: 'HR Executive – Talent Acquisition', company: 'deccan-logistics', category: 'human-resources', locations: ['chennai'], skills: ['Communication', 'Excel'], jobType: 'full_time', workMode: 'onsite', experienceLevel: 'entry', experience: [1, 3], sector: 'private', salary: [350000, 500000, 'year'], postedDaysAgo: 11, deadlineInDays: 19 },
  { title: 'Probationary Officer', company: 'demo-state-public-service-board', category: 'banking', locations: ['pan-india'], skills: ['Communication'], jobType: 'full_time', workMode: 'onsite', experienceLevel: 'fresher', experience: [0, 0], sector: 'government', salary: [48480, 85920, 'month'], postedDaysAgo: 3, deadlineInDays: 24, isFeatured: true, government: { department: 'Cooperative Bank Cadre, Demo State (fictional)', advertisementNumber: 'DSPSB/PO/DEMO', totalVacancies: 300, applicationFee: '₹850 (General); ₹175 (reserved categories)', ageLimit: '20–30 years', selectionProcess: ['Preliminary exam', 'Main exam', 'Interview'] }, tags: ['bank', 'po'] },
  { title: 'Primary School Teacher', company: 'lotus-health-foundation', category: 'teaching', locations: ['bhubaneswar'], skills: ['Communication'], jobType: 'contract', workMode: 'onsite', experienceLevel: 'entry', experience: [0, 2], sector: 'ngo', salary: [18000, 22000, 'month'], postedDaysAgo: 14, deadlineInDays: 16, applyEmail: true },
  { title: 'Full Stack Developer (MERN)', company: 'indus-cloud-systems', category: 'software-development', locations: ['noida', 'remote'], skills: ['MongoDB', 'React', 'Node.js', 'JavaScript'], jobType: 'full_time', workMode: 'remote', experienceLevel: 'entry', experience: [0, 2], sector: 'mnc', salary: [600000, 900000, 'year'], batches: [year - 2, year - 1, year], postedDaysAgo: 1, deadlineInDays: 21, tags: ['mern', 'full stack'] },
  { title: 'Python Developer Intern', company: 'deccan-logistics', category: 'software-development', locations: ['chennai', 'remote'], skills: ['Python', 'Django', 'SQL'], jobType: 'internship', workMode: 'hybrid', experienceLevel: 'fresher', experience: [0, 0], sector: 'private', salary: [12000, 18000, 'month'], batches: [year, year + 1], postedDaysAgo: 0, deadlineInDays: 9 },
  { title: 'Engineering Manager', company: 'kaveri-fintech', category: 'software-development', locations: ['pune', 'bengaluru'], skills: ['Java', 'Spring Boot', 'AWS'], jobType: 'full_time', workMode: 'hybrid', experienceLevel: 'lead', experience: [10, null], sector: 'startup', salary: [5000000, 7000000, 'year'], postedDaysAgo: 15, deadlineInDays: 30 },
  { title: 'Freelance Illustrator', company: 'pixelforge-studios', category: 'design', locations: ['remote'], skills: ['Figma'], jobType: 'freelance', workMode: 'remote', experienceLevel: 'entry', experience: [1, 3], sector: 'startup', salary: [10000, 30000, 'one_time'], postedDaysAgo: 20, deadlineInDays: null },
  // Deadline already passed: the expiry task should flip this to `expired` and hide it.
  { title: 'Retail Store Associate', company: 'saffron-retail-labs', category: 'sales', locations: ['delhi-ncr'], skills: ['Customer Service'], jobType: 'full_time', workMode: 'onsite', experienceLevel: 'fresher', experience: [0, 1], sector: 'private', salary: [180000, 220000, 'year'], postedDaysAgo: 30, deadlineInDays: -2 },
];
