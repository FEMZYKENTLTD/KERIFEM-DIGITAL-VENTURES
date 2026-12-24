export const cases = [
  {
    id: 'knowledge-land-cbt',
    status: 'Implemented education software',
    problem:
      'Schools need a repeatable examination workflow instead of disconnected paper questions and marks.',
    solution:
      'The suite gives administrators tools to prepare assessments and students an interface to sit them.',
    contribution: 'Olufemi Benua Keripe is credited as lead developer.',
    features: [
      'Question import and administration',
      'Timed student exam interface',
      'Practice sessions and grading configuration',
    ],
  },
  {
    id: 'femzyk-fleet',
    status: 'Java Desktop Edition · separate Web Edition',
    problem:
      'Fleet operators need vehicle, driver, trip and cost records to stay connected across daily operations.',
    solution:
      'The Java Desktop Edition stores fleet records and reports locally. The separate browser-based Web Edition has its own dashboard, shown in a static source-repository capture. Screenshots document the interface only and do not verify a current public deployment.',
    contribution: 'Olufemi Benua Keripe developed the fleet system as a SIWES project.',
    features: [
      'Vehicle and driver records',
      'Trips, assignments and maintenance',
      'Fuel, expenses and reporting',
      'Separate browser-based Web Edition with its own dashboard capture',
    ],
    unverifiedDeploymentUrl: 'https://femzyk-fleet.vercel.app',
  },
  {
    id: 'resumerank',
    status: 'Post-training demonstration · 3MTT AI and ML',
    problem:
      'Reviewers need a way to extract and compare candidate documents without delegating hiring decisions to software.',
    solution:
      'A Python document pipeline extracts text from PDF and DOCX files and scores matches against a job description for human review.',
    contribution:
      'Olufemi Benua Keripe built the project as a demonstration after 3MTT AI and ML training.',
    features: [
      'PDF and DOCX ingestion',
      'FastAPI and background processing',
      'Keyword comparison with manual review',
    ],
  },
  {
    id: 'contact-book-pro',
    status: 'Implemented desktop application',
    problem: 'Contacts need to be searchable and accidental deletions recoverable.',
    solution: 'A Wails interface connects contact entry and search to Go data and recovery logic.',
    contribution: 'Published under the FEMZYK GitHub profile as portfolio work.',
    features: [
      'Create and edit contact records',
      'Search and input validation',
      'Recycle bin and restore',
    ],
  },
  {
    id: 'stock-analysis',
    status: 'Educational desktop project',
    problem: 'Learners need a way to visualize basic calculations on lists of prices.',
    solution:
      'A JavaFX interface exposes array and list operations using manually entered data, not a market feed.',
    contribution: 'Published under the FEMZYK GitHub profile as an educational project.',
    features: ['Average and maximum calculations', 'Occurrence counting', 'Cumulative sums'],
  },
  {
    id: 'femzyk-ecommerce',
    status: 'Implemented desktop application',
    problem:
      'Small businesses need a simple, locally run front end to browse products, manage a cart and place orders without depending on a web backend.',
    solution:
      'A JavaFX desktop application mirrors the console e-commerce domain: product catalog, shopping cart, order placement and input validation, with Maven build and JavaFX GUI.',
    contribution:
      'Olufemi Benua Keripe built the JavaFX front end and shared the domain classes with a console demonstration.',
    features: [
      'Product catalogue and browsing',
      'Shopping cart and order placement',
      'Input validation and error handling',
      'JavaFX desktop UI with Maven',
    ],
  },
  {
    id: 'airline-whatsapp-ai-bot',
    status: 'Repository implementation · public deployment not verified',
    problem:
      'Travellers need flight information and booking help through the messaging apps they already use, while operators need a structured admin view.',
    solution:
      'The source repository describes a .NET 8 multi-channel implementation integrating WhatsApp and Telegram with airline flight search (Amadeus API plus scraping fallback), Azure OpenAI retrieval-augmented generation, a JWT-secured admin API, SQLite and Docker. No public deployment or live provider integration has been verified for this portfolio.',
    contribution:
      'Olufemi Benua Keripe architected the multi-channel bot, wired the Amadeus and Azure OpenAI integrations, and built the JWT admin API and Docker configuration.',
    features: [
      'WhatsApp and Telegram bot channels',
      'Amadeus API flight search with scraping fallback',
      'Azure OpenAI RAG for travel Q&A',
      'JWT-secured admin API',
      'SQLite persistence and Docker',
    ],
  },
  {
    id: 'femzyk-chat',
    status: 'Implemented real-time networking demo',
    problem:
      'Learners need a concrete example of how socket-based real-time communication works between a server and many clients.',
    solution:
      'A socket-based chat application where a central server assigns unique user IDs, broadcasts messages live across connected clients, and handles concurrent logins with thread-safe state, built with Maven.',
    contribution:
      'Olufemi Benua Keripe built the ChatServer and ChatClient components and the Maven project structure as a CS 1103-01 Unit 7 demonstration.',
    features: [
      'Central chat server with unique user IDs',
      'Live message broadcast across connected clients',
      'Concurrent login handling with thread-safe state',
      'Maven build',
    ],
  },
  {
    id: 'femzyk-market',
    status: 'Next.js implementation · local sample-data capture; production flows unverified',
    problem:
      'A modern digital store needs a performant storefront with customer accounts, guest checkout, admin tooling and flexible payment handling.',
    solution:
      'A Next.js 15 storefront and operations app with TypeScript, Tailwind CSS and SQLite, including customer accounts, guest checkout, admin console, support tickets, service-project workspaces and swappable payment-provider adapters. The portfolio screenshot came from a local run with sample catalog data; production authentication, checkout, payment and admin workflows were not verified.',
    contribution:
      'Olufemi Benua Keripe developed the Next.js 15 application with admin console, payment adapters and operations tooling on Node 22 with SQLite.',
    features: [
      'Customer accounts and guest checkout',
      'Admin console and support tickets',
      'Service-project workspaces',
      'Payment-provider adapters',
      'Next.js 15, TypeScript, Tailwind, SQLite',
    ],
  },
  {
    id: 'civic-relay',
    status: 'Portfolio project · synthetic event-time observatory',
    problem:
      'A missing or stale sensor reading should not be mistaken for a clear corridor; operators need to see both the observation and its age.',
    solution:
      'Civic Relay journals synthetic readings in SQLite, builds independent corridor and feed-quality projections, and replays scenarios in a browser. It has no live traffic connector or dispatch-command route.',
    contribution:
      'The repository credits this portfolio project to Olufemi Keripe and includes the FastAPI API, event journal, projections and replay logic.',
    features: [
      'Synthetic traffic scenarios and a replay timeline',
      'Durable SQLite event journal with per-subscriber cursors',
      'Independent corridor-state and feed-quality projections',
      'Explicit stale, missing and unverified reading states',
    ],
  },
  {
    id: 'northline-contact-kit',
    status: 'Fictional contact workflow and embed demo',
    problem:
      'A contact workflow benefits from server-side validation and a way to review a draft before it is submitted; embedding it should not require the host site to share its layout.',
    solution:
      'Northline provides a standalone contact desk, GET preview and POST demo receipt, plus a versioned iframe and optional resize bridge. It sends no email and stores no submissions.',
    contribution:
      'The repository contains the plain HTML and Node implementation, server handlers and automated checks. Example contact details are fictional.',
    features: [
      'Server-side validation and review-before-submit',
      'Separate preview and demo submission responses',
      'Versioned iframe, theme selection and optional resize bridge',
      'No email delivery, ticket creation or database persistence',
    ],
  },
  {
    id: 'reflow-lab',
    status: 'Responsive front-end lesson prototype',
    problem:
      'A dense desktop lesson can become cramped on narrow screens and make reading order harder to follow.',
    solution:
      'Reflow Lab pairs fluid layout with compact and wide image compositions; the lesson, transcript and lesson map reflow while the video keeps its 16:9 shape. It is a front-end prototype, not a course platform.',
    contribution:
      'The repository includes the original page, visual assets, transcript, browser captures and responsive verification evidence.',
    features: [
      'Single-column narrow layout and two-column wide layout',
      'Responsive image selection and art direction',
      'Video transcript and text alternative',
      'Repository documents Chromium and Firefox checks at seven viewport widths',
    ],
  },
  {
    id: 'femzyk-weather',
    status: 'Educational desktop project · CS 1103-01 Unit 8',
    problem:
      'A city search must resolve a location, present useful current and hourly weather, and handle API failures without freezing the interface.',
    solution:
      'The JavaFX client resolves a city through Open-Meteo, fetches current conditions and an eight-hour forecast, converts units locally, and saves recent searches on the device.',
    contribution:
      'The source README identifies this as a CS 1103-01 Unit 8 assignment; it is presented here as educational work, not a commercial deployment.',
    features: [
      'Open-Meteo geocoding and forecast requests with timeouts',
      'Current conditions and an eight-hour forecast strip',
      'Celsius/Fahrenheit and km/h/mph display controls',
      'Recent-search history and typed API error handling',
    ],
  },
] as const;
