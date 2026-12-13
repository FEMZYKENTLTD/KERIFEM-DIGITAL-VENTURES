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
    category: 'Operations software',
    copy: 'Fleet operations software covering vehicles, assignments, trips, fuel and reporting, with desktop and web editions.',
    stack: 'Java 17 · Swing · SQLite',
    // Private repository: no public source link.
    shots: screenshots.fleet,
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
    copy: 'A multi-channel service-request platform integrating WhatsApp and Telegram with airline flight search (Amadeus API + scraping), Azure OpenAI RAG, JWT admin API, SQLite and Docker.',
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
    copy: 'A Next.js 15 storefront and operations app with customer accounts, guest checkout, admin console, support tickets, service-project workspaces and payment-provider adapters.',
    stack: 'Next.js 15 · TypeScript · Tailwind · SQLite',
    repo: `${github}FeMzYK-MARKET`,
    shots: [
      ['/projects/femzyk-market-storefront.webp', 'FEMZYK MARKET local storefront'],
      ['/projects/femzyk-market-product.webp', 'FEMZYK MARKET sample product detail'],
    ],
  },
];
