import { screenshots } from './screenshots';
const github = 'https://github.com/FEMZYKENTLTD/';
type Project = {
  title: string;
  category: string;
  copy: string;
  stack: string;
  /**
   * Public source URL. Omitted when the repository is private: a "View source" link
   * that returns 404 advertises something the visitor cannot reach. Two projects
   * (the CBT suite and the fleet system) are private, and the site audit caught the
   * dead links rather than the browser suite, because a 404 is a valid HTTP response.
   */
  repo?: string;
  shots: readonly (readonly [string, string])[];
  shotGroups?: readonly {
    label: string;
    shots: readonly (readonly [string, string])[];
  }[];
};
export const work: Project[] = [
  {
    title: 'Knowledge Land CBT Suite',
    category: 'Education software',
    copy: 'A computer-based examination suite with student exam screens, scoring and exam administration.',
    stack: 'Java · JavaFX · Supabase',
    // Private repository: no public source link.
    shots: [['/projects/klc-splash.png', 'CBT Suite startup screen'], ...screenshots.klc],
  },
  {
    title: 'FEMZYK Fleet & Transport Management',
    category: 'Fleet operations software',
    copy: 'The Java Desktop Edition manages vehicles, drivers, trips, fuel, maintenance, expenses and reporting. A separate browser-based Web Edition is shown below; its deployment has not been independently verified.',
    stack:
      'Java Desktop: Java 17 · Swing · SQLite | Web: Next.js 16 · React 19 · PostgreSQL (Supabase)',
    // Private repository: no public source link.
    shots: [...screenshots.fleet, ...screenshots.fleetWeb],
    shotGroups: [
      { label: 'Java Desktop Edition', shots: screenshots.fleet },
      { label: 'Web Edition', shots: screenshots.fleetWeb },
    ],
  },
  {
    title: 'ResumeRank',
    category: 'Document workflow capstone',
    copy: 'Extracts PDF and DOCX text and compares keywords against a job description for human review. Scores do not make hiring decisions.',
    stack: 'Python · FastAPI · Streamlit · Celery',
    repo: `${github}Resume-Screening-Classifier`,
    shots: [
      [
        '/projects/resumerank.webp',
        'Document screening dashboard with job description and upload controls',
      ],
    ],
  },
  {
    title: 'Contact Book Pro',
    category: 'Desktop productivity',
    copy: 'A desktop address book with search, input validation and a recycle bin for restoring deleted contacts.',
    stack: 'Go · Wails',
    repo: `${github}Contact_Book_Pro`,
    shots: screenshots.contacts,
  },
  {
    title: 'Stock Analysis JavaFX App',
    category: 'Desktop data utilities',
    copy: 'An educational desktop tool that calculates averages, maxima, occurrence counts and cumulative sums from manually entered prices.',
    stack: 'Java · JavaFX · Maven',
    repo: `${github}stock-analysis-javafx`,
    shots: screenshots.stock,
  },
  {
    title: 'FEMZYK E-Commerce System',
    category: 'E-commerce desktop',
    copy: 'A JavaFX e-commerce front end with product catalog, shopping cart, order placement and input validation, sharing the same domain classes with a console demonstration.',
    stack: 'Java · JavaFX · Maven',
    repo: `${github}FEMZYK-ECommerceSystem`,
    shots: [
      [
        '/projects/femzyk-ecommerce-gui.png',
        'FEMZYK E-Commerce System: product catalogue, cart and order screens',
      ],
      [
        '/projects/femzyk-ecommerce-validation.png',
        'FEMZYK E-Commerce System: input validation on the checkout form',
      ],
    ],
  },
  {
    title: 'Airline & WhatsApp AI Bot',
    category: 'Automation & AI',
    copy: 'A .NET 8 multi-channel service-request implementation for WhatsApp and Telegram, airline flight search, Azure OpenAI RAG, a JWT admin API and SQLite. No public deployment is linked or verified.',
    stack: '.NET 8 · Azure OpenAI · WhatsApp · Telegram',
    repo: `${github}AIRLINE-SCRAPING-WHATSAPP-BOT`,
    // No genuine screenshot has been captured: this project needs the .NET 8 SDK
    // and NuGet endpoints that are unreachable in this environment. Rather than
    // show a placeholder, the image slot is omitted entirely. The project summary
    // and source link above are accurate and remain.
    shots: [],
  },
  {
    title: 'FEMZYK Chat Application',
    category: 'Real-time networking',
    copy: 'A socket-based chat application: a central server assigns unique user IDs, broadcasts messages live across connected clients, and handles concurrent logins with thread-safe state.',
    stack: 'Java · Sockets · Maven',
    repo: `${github}FEMZYK-ChatApplication`,
    shots: [
      [
        '/projects/femzyk-chat-multiclient.png',
        'FEMZYK Chat Application: one server console with three concurrent clients',
      ],
      [
        '/projects/femzyk-chat-client.png',
        'FEMZYK Chat Application: client connection and broadcast messages',
      ],
    ],
  },
  {
    title: 'FEMZYK MARKET',
    category: 'Web storefront',
    copy: 'A Next.js 15 storefront and operations app with customer accounts, guest checkout, support tools and configurable payment adapters. Portfolio screenshots use a local sample-data run; live payment, authentication and admin workflows are not verified.',
    stack: 'Next.js 15 · TypeScript · Tailwind · SQLite',
    repo: `${github}FeMzYK-MARKET`,
    shots: [
      ['/projects/femzyk-market-storefront.webp', 'FEMZYK MARKET local storefront'],
      [
        '/projects/femzyk-market-catalog.webp',
        'FEMZYK MARKET local product catalogue with sample data',
      ],
      ['/projects/femzyk-market-product.webp', 'FEMZYK MARKET sample product detail'],
    ],
  },
  {
    title: 'Civic Relay',
    category: 'Event-driven systems',
    copy: 'A synthetic traffic observatory for a fictional city, with timestamped readings, independent corridor and feed-quality projections, and replayable scenarios. It does not ingest live traffic.',
    stack: 'Python 3.13 · FastAPI · SQLite · SVG/JavaScript',
    repo: `${github}Civic-Relay`,
    shots: [
      [
        '/projects/civic-relay-observatory.webp',
        'Civic Relay synthetic morning-surge scenario with a replay timeline',
      ],
    ],
  },
  {
    title: 'Northline Contact Kit',
    category: 'Web tools & integrations',
    copy: 'A reusable fictional contact desk and embeddable form with server-side validation and review-before-submit. It sends no email and stores no submissions.',
    stack: 'Node.js · HTML · JavaScript · iframe',
    repo: `${github}Northline-Contact-Kit`,
    shots: [
      [
        '/projects/northline-contact-desk.webp',
        'Northline Contact Kit fictional contact desk with server preview',
      ],
      [
        '/projects/northline-embed-studio.webp',
        'Northline Embed Studio configuring a themed iframe preview',
      ],
    ],
  },
  {
    title: 'Reflow Lab',
    category: 'Responsive web design',
    copy: 'A one-page lesson prototype that reflows for narrow and wide screens while preserving reading order, transcript access and the video’s 16:9 frame.',
    stack: 'HTML · CSS · JavaScript',
    repo: `${github}Reflow-Lab`,
    shots: [
      ['/projects/reflow-lab-cover.webp', 'Reflow Lab responsive lesson prototype cover'],
      ['/projects/reflow-lab-wide.webp', 'Reflow Lab wide lesson layout with transcript and map'],
      ['/projects/reflow-lab-narrow.webp', 'Reflow Lab narrow mobile lesson layout'],
    ],
  },
  {
    title: 'FEMZYK Weather',
    category: 'Educational desktop software',
    copy: 'A JavaFX Open-Meteo client for city search, current conditions and an eight-hour forecast, with local unit conversion and saved search history. Educational project (CS 1103-01, Unit 8).',
    stack: 'Java · JavaFX · Maven · Open-Meteo',
    repo: `${github}FEMZYK-WeatherApp`,
    shots: [
      [
        '/projects/femzyk-weather-newyork-day.webp',
        'FEMZYK Weather JavaFX New York day view and forecast strip',
      ],
      [
        '/projects/femzyk-weather-tokyo-night.webp',
        'FEMZYK Weather JavaFX Tokyo night view in Fahrenheit',
      ],
    ],
  },
];
