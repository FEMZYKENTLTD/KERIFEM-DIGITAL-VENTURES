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
    status: 'Desktop implementation and separate web edition',
    problem:
      'Vehicle records, assignments and operating costs are difficult to reconcile when managed separately.',
    solution:
      'The desktop edition combines fleet records and reporting in a local database; a separate Next.js web edition is available at the project’s listed URL.',
    contribution: 'Olufemi Benua Keripe developed the fleet system as a SIWES project.',
    features: [
      'Vehicle and driver records',
      'Trips, assignments and maintenance',
      'Fuel, expenses and reporting',
    ],
    live: 'https://femzyk-fleet.vercel.app',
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
    status: 'Implemented automation and AI platform',
    problem:
      'Travellers need flight information and booking help through the messaging apps they already use, while operators need a structured admin view.',
    solution:
      'A multi-channel service-request platform on .NET 8 that integrates WhatsApp and Telegram with airline flight search (Amadeus API plus scraping fallback), Azure OpenAI retrieval-augmented generation, a JWT-secured admin API, SQLite persistence and Dockerised deployment.',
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
    status: 'Implemented Next.js storefront',
    problem:
      'A modern digital store needs a performant storefront with customer accounts, guest checkout, admin tooling and flexible payment handling.',
    solution:
      'A Next.js 15 storefront and operations app with TypeScript, Tailwind CSS and SQLite: customer accounts, guest checkout, admin console, support tickets, service-project workspaces and swappable payment-provider adapters.',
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
] as const;
