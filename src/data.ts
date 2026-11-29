export const PALETTE = {
  night: '#0d1033',
  deep: '#070920',
  paper: '#f3ecdc',
  ink: '#161a4a',
  marigold: '#ffb020',
  coral: '#ff4f81',
  cyan: '#3fd0ff',
  mint: '#5ef0b0',
  violet: '#a78bfa',
}

export const CONTACT = {
  name: 'Sumit Chaubey',
  title: 'Full stack developer',
  city: 'Mumbai, India',
  email: 'sumitchaubey360@gmail.com',
  resumePdf: '/Sumit-Chaubey-Resume.pdf',
}

export type Stat = { value: string; label: string }

export type Station = {
  id: string
  /** Short name painted on the signboard outside the house. */
  sign: string
  name: string
  org?: string
  pos: [number, number]
  color: string
  summary: string
  points: string[]
  stack?: string[]
  stats?: Stat[]
  /** Included in the project list of the plain résumé. */
  project?: boolean
}

export const STATIONS: Station[] = [
  {
    id: 'about',
    sign: 'About me',
    name: 'Sumit Chaubey',
    org: 'Full stack developer, Mumbai',
    pos: [0, 0],
    color: PALETTE.marigold,
    summary:
      'I build and speed up the systems behind financial products: account onboarding, payments, credit ratings and lending.',
    points: [
      'Manager at Motilal Oswal (on payroll) since March 2026, leading a team of four: two backend developers, one frontend developer and one intern.',
      'Software engineer at CARE Ratings, July 2025 to February 2026.',
      'Software engineer at Corporatehunt, March 2021 to June 2025.',
      'B.Sc. in Computer Science, Mumbai, 2019 to 2022.',
    ],
  },
  {
    id: 'ekyc',
    sign: 'eKYC 3.0',
    name: 'eKYC 3.0 Platform',
    org: 'Motilal Oswal',
    pos: [-24, -16],
    color: PALETTE.cyan,
    project: true,
    summary:
      'The next generation of the digital Demat and trading account onboarding platform, rebuilt on a modern stack with a 16-stage customer journey.',
    stats: [{ value: '16', label: 'onboarding stages' }],
    points: [
      'Designed and built the backend APIs in C# and .NET 8 that own the 16-stage flow and its integrations with KRA, DigiLocker, bank verification and e-sign providers.',
      'Built the customer-facing web app and the internal operations and verifier consoles in React and TypeScript.',
      'Designed PostgreSQL schemas with Entity Framework Core, with background jobs and messaging on Hangfire and AWS SQS.',
      'Deployed and ran the services on AWS (EKS, S3, CloudFront, API Gateway) with Docker and Kubernetes.',
      'Added security, resilience and observability with JWT, Polly, Serilog and Prometheus.',
      'Earlier, built APIs and UI flows for the original eKYC / e-MORD platform on Web API, Web Forms, SQL Server and React.',
    ],
    stack: ['C#', '.NET 8', 'ASP.NET Core', 'React', 'TypeScript', 'PostgreSQL', 'AWS', 'Docker', 'Kubernetes'],
  },
  {
    id: 'qa',
    sign: 'QA workshop',
    name: 'Agentic QA Automation Suite',
    org: 'Motilal Oswal',
    pos: [-6, -38],
    color: PALETTE.mint,
    project: true,
    summary:
      'A self-driving test suite that opens a real Demat and trading account from registration to Client ID, covering PAN, DigiLocker, bank verification, selfie liveness and Aadhaar eSign.',
    stats: [
      { value: '147', label: 'checks per run' },
      { value: 'under 9 min', label: 'for the full journey' },
      { value: '7', label: 'OTPs read automatically' },
    ],
    points: [
      'Adaptive rather than scripted: it recognises each page from the application’s own routing and handles different customer and compliance paths.',
      'Automated OTP handling end to end with an Android SMS relay app and an IMAP mailbox reader.',
      'Shipped a self-serve React dashboard with a run wizard and live streaming of the test browser, targeting 90% of manual regression cases as automatable.',
      'Every run produces screenshots, API logs and video evidence.',
      'Safe for production use, with read-only database access and encrypted, masked test data.',
    ],
    stack: ['TypeScript', 'Node.js', 'NestJS', 'Playwright', 'React', 'PostgreSQL', 'Kotlin (Android)'],
  },
  {
    id: 'perf',
    sign: 'Speed lab',
    name: 'Speed lab',
    org: 'Performance work across projects',
    pos: [22, -30],
    color: PALETTE.coral,
    summary: 'Making slow things fast is the part of the job I enjoy most.',
    stats: [
      { value: '4 hours', label: 'before' },
      { value: '10 to 15 min', label: 'after' },
    ],
    points: [
      'Cut the run time of a critical stored procedure from 4 hours to 10 to 15 minutes.',
      'Sped up several long-running APIs through query tuning, indexing and refactoring.',
      'Tuned SQL and indexes on the CARE Rating Tracker for large-scale rating data.',
      'Raised transaction throughput on the Fund Transfer System by optimising queries and stored procedures.',
    ],
    stack: ['SQL Server', 'PostgreSQL', 'Query tuning', 'Indexing'],
  },
  {
    id: 'funds',
    sign: 'Fund transfer',
    name: 'Fund Transfer System',
    org: 'Motilal Oswal',
    pos: [42, -8],
    color: PALETTE.marigold,
    project: true,
    summary:
      'A secure, high-performance payment gateway that several applications use to process fund transfers under strict compliance and security standards.',
    points: [
      'Designed and built secure REST APIs for fund transfer processing and validation.',
      'Integrated multiple internal systems into one transaction workflow.',
      'Implemented transaction logging, error handling and reconciliation.',
      'Built transaction monitoring screens in Web Forms and React.',
      'Met financial security standards and audit requirements.',
    ],
    stack: ['Web API', 'Web Forms', 'SQL Server', 'React'],
  },
  {
    id: 'care',
    sign: 'CARE Ratings',
    name: 'CARE Rating Tracker and Code of Conduct',
    org: 'CARE Ratings',
    pos: [30, 20],
    color: PALETTE.violet,
    project: true,
    summary:
      'Two enterprise systems: CART, a rating intelligence platform with credit information across the Indian rating universe, and an internal compliance platform for declaring holdings and conflicts of interest.',
    points: [
      'CART: designed and optimised schemas and complex SQL for large-scale rating data.',
      'CART: built search, filtering and comparison tools, and supported both the admin and client portals.',
      'Code of Conduct: built MVC modules for declaration submission, review and approval.',
      'Code of Conduct: added validation rules for accurate, complete disclosures and role-based access for employees, reviewers and compliance teams.',
    ],
    stack: ['ASP.NET MVC', 'ASP.NET Web Forms', 'SQL Server', 'jQuery'],
  },
  {
    id: 'neo',
    sign: 'NeoGrowth',
    name: 'AdvanceSuite and Reportals',
    org: 'NeoGrowth',
    pos: [4, 34],
    color: PALETTE.mint,
    project: true,
    summary:
      'An enterprise loan management platform covering the full loan lifecycle from application to post-closure, plus a reporting platform built on SAP Crystal Reports.',
    points: [
      'Built modules for loan processing, compliance checks and document management.',
      'Built and maintained REST APIs for business workflows and integrations.',
      'Refactored legacy components during the V2.0 upgrade for better scalability.',
      'Designed complex Crystal Reports for financial and operational analytics, with optimised SQL queries and views for high-volume reporting.',
      'Worked directly with business stakeholders to deliver accurate reports.',
    ],
    stack: ['Web Forms', 'Web API', 'SQL Server', 'JavaScript', 'SAP Crystal Reports'],
  },
  {
    id: 'modern',
    sign: 'Modernisation',
    name: 'Modernisation',
    org: 'Legacy to modern',
    pos: [-26, 26],
    color: PALETTE.cyan,
    summary: 'Moving old systems forward without stopping the business that runs on them.',
    points: [
      'Migrated applications to .NET 8, improving performance, security and maintainability.',
      'Built a proof of concept for a branch-by-branch migration from a monolithic legacy system to microservices, so modernisation can happen in phases.',
      'Rebuilt eKYC on a modern stack as eKYC 3.0.',
    ],
    stack: ['.NET 8', 'Microservices', 'Docker', 'Kubernetes'],
  },
  {
    id: 'skills',
    sign: 'Skills',
    name: 'Skills',
    org: 'What I work with',
    pos: [-46, 4],
    color: PALETTE.violet,
    summary: 'Backend-leaning full stack, with most of my depth in .NET and SQL.',
    points: [
      'Languages: C#, TypeScript, JavaScript.',
      'Frameworks: .NET Core, ASP.NET MVC, Web Forms, Node.js / NestJS, React.',
      'Web: Web API, Ajax, jQuery, HTML / CSS, Bootstrap.',
      'Databases: MS-SQL, PostgreSQL, MongoDB (basic).',
      'Cloud and tools: AWS, Docker, Kubernetes, Playwright.',
    ],
  },
  {
    id: 'contact',
    sign: 'Contact',
    name: 'Get in touch',
    org: 'Mumbai, India',
    pos: [-48, -30],
    color: PALETTE.coral,
    summary: 'If you are hiring, or want to talk about onboarding, payments or performance work, email me.',
    points: [],
  },
]

export const EXPERIENCE = [
  {
    role: 'Manager',
    org: 'Motilal Oswal (on payroll)',
    when: 'March 2026 to present',
    note: 'Leading a four-person development team: two backend developers, one frontend developer and one intern.',
  },
  { role: 'Software Engineer', org: 'CARE Ratings', when: 'July 2025 to February 2026' },
  { role: 'Software Engineer', org: 'Corporatehunt Pvt Ltd', when: 'March 2021 to June 2025' },
]

export const EDUCATION = [
  { what: 'B.Sc. (Computer Science)', when: '2019 to 2022, Mumbai' },
  { what: 'HSC (Science)', when: '2019, Mumbai' },
]

export const ACHIEVEMENTS = [
  'Built an autonomous QA automation suite that completes the full Demat account-opening journey in under 9 minutes, passing 147 checks per run with screenshots, API logs and video evidence.',
  'Reduced the run time of a critical stored procedure from 4 hours to 10 to 15 minutes.',
  'Optimised multiple long-running APIs through query tuning, indexing and refactoring.',
  'Migrated applications to .NET 8, improving performance, security and maintainability.',
  'Built a proof of concept for branch-wise migration from a monolithic legacy system to microservices.',
]

export const SKILLS: [string, string][] = [
  ['Languages', 'C#, TypeScript, JavaScript'],
  ['Frameworks', '.NET Core, ASP.NET MVC, Web Forms, Node.js / NestJS, React'],
  ['Web', 'Web API, Ajax, jQuery, HTML / CSS, Bootstrap'],
  ['Databases', 'MS-SQL, PostgreSQL, MongoDB (basic)'],
  ['Cloud and tools', 'AWS, Docker, Kubernetes, Playwright'],
]

/** 3D models used under Creative Commons Attribution, which requires naming their authors. */
export const CREDITS: { what: string; title: string; author: string; url: string }[] = [
  { what: 'Assault rifle and its red-dot sight', title: 'low-poly AK-74M Zenitco', author: 'D_U', url: 'https://sketchfab.com/3d-models/35ad8e37a513453cbbbd04064fa5fb79' },
  { what: 'SMG', title: 'low-poly HK UMP 45', author: 'D_U', url: 'https://sketchfab.com/3d-models/3ecb42da2ea04ee695ba6092a683b9f9' },
  { what: 'Pistol', title: 'low-poly Colt M45A1', author: 'D_U', url: 'https://sketchfab.com/3d-models/5644f224a4264e9b80bbb2c897c61eca' },
  { what: 'Red-dot sights for the SMG and pistol', title: 'low-poly Collimator Set', author: 'D_U', url: 'https://sketchfab.com/3d-models/288373d26dd84db2898920222ac3e430' },
  { what: 'Buggy', title: 'Apocalyptic Off Road Buggy', author: 'geevisual55', url: 'https://sketchfab.com/3d-models/5aacc30acdc5455aac98f44f5bc8c043' },
  { what: 'Trees', title: 'oak trees', author: 'DJMaesen', url: 'https://sketchfab.com/3d-models/d841c3bcc5324daebee50f45619e05fc' },
]
