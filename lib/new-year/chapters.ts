/**
 * THE YEAR WE MADE IT. — Central chapter data model.
 *
 * Every month is described once here and rendered by a single ChapterRenderer,
 * so the twelve chapters share one cohesive visual language instead of twelve
 * duplicated page systems. The narrative copy is the approved production text
 * and must be preserved verbatim.
 */

export type ChapterInteractionKind =
  | 'candle' // 01 — light the first candle / awaken first light
  | 'heart' // 02 — open an illuminated heart
  | 'storm' // 03 — break through a storm to reveal light
  | 'window' // 04 — illuminate a window of light / release a prayer
  | 'seed' // 05 — watch a seed develop into a plant
  | 'rise' // 06 — interactive rising animation (restoration)
  | 'horizon' // 07 — follow a trail of light toward the horizon
  | 'grace' // 08 — atmospheric golden blessing reveal
  | 'gateway' // 09 — unlock a golden gateway
  | 'page' // 10 — open an illuminated book / turn a page
  | 'candles' // 11 — light multiple candles of gratitude
  | 'door'; // 12 — open the final door into the celebration

export interface ChapterVisual {
  /** Two-stop vertical background gradient (top, bottom) for the environment. */
  sky: [string, string];
  /** Primary atmospheric glow colour. */
  glow: string;
  /** Secondary accent used for particles and lines. */
  spark: string;
  /** A short label describing the environment, used for captions/aria. */
  environment: string;
}

export interface Chapter {
  id: number;
  /** Zero-padded chapter number, e.g. "01". */
  number: string;
  /** Month name, e.g. "JANUARY". */
  name: string;
  /** Emotional headline, e.g. "WE BEGAN." */
  headline: string;
  /** Original narrative. */
  narrative: string;
  /** One-line theme summary. */
  theme: string;
  interaction: ChapterInteractionKind;
  visual: ChapterVisual;
}

export const CHAPTERS: readonly Chapter[] = [
  {
    id: 1,
    number: '01',
    name: 'JANUARY',
    headline: 'WE BEGAN.',
    theme: 'New beginnings, hope and expectations.',
    narrative:
      'We stepped into another year carrying dreams, expectations and prayers.\n\nWe did not know everything the months ahead would bring, but we dared to hope.\n\nWe believed that something beautiful was possible.\n\nEvery journey begins somewhere, and this was ours.',
    interaction: 'candle',
    visual: {
      sky: ['#1a1410', '#3a2a14'],
      glow: '#ffcf7a',
      spark: '#ffd9a0',
      environment: 'Soft golden dawn and a new horizon',
    },
  },
  {
    id: 2,
    number: '02',
    name: 'FEBRUARY',
    headline: 'WE LOVED.',
    theme: 'Family, affection, kindness and togetherness.',
    narrative:
      'Through the ordinary days and unexpected moments, we were reminded that love remains one of life\'s greatest blessings.\n\nSometimes it was a phone call, a helping hand, a word of encouragement or someone simply refusing to give up on us.\n\nWe discovered that the smallest expressions of love can leave the deepest impressions.',
    interaction: 'heart',
    visual: {
      sky: ['#1f1412', '#4a2018'],
      glow: '#ff9a6b',
      spark: '#ffc79a',
      environment: 'Warm amber illumination and intimate light',
    },
  },
  {
    id: 3,
    number: '03',
    name: 'MARCH',
    headline: 'WE FOUGHT.',
    theme: 'Resilience and courage.',
    narrative:
      'Not every battle made noise.\n\nSome struggles happened behind smiles. Some burdens were carried quietly. There were moments when things became difficult, but we kept moving.\n\nWe refused to allow a difficult chapter to define our entire story.',
    interaction: 'storm',
    visual: {
      sky: ['#0d1018', '#232838'],
      glow: '#9fb6ff',
      spark: '#cdd8ff',
      environment: 'Atmospheric storm clouds and emerging light',
    },
  },
  {
    id: 4,
    number: '04',
    name: 'APRIL',
    headline: 'WE BELIEVED.',
    theme: 'Faith, prayer and patience.',
    narrative:
      'When answers seemed delayed, faith reminded us to keep trusting.\n\nWe discovered that even when we could not understand the journey, we could still believe that better days were possible.\n\nWe prayed, we waited and we continued believing.',
    interaction: 'window',
    visual: {
      sky: ['#0c0a14', '#241a30'],
      glow: '#ffd98a',
      spark: '#fff0cf',
      environment: 'Golden light entering a dark environment',
    },
  },
  {
    id: 5,
    number: '05',
    name: 'MAY',
    headline: 'WE GREW.',
    theme: 'Growth, transformation and maturity.',
    narrative:
      'Growth did not always arrive comfortably.\n\nSome lessons humbled us. Some experiences changed our perspectives. Some moments taught us to appreciate the things we once overlooked.\n\nWe were becoming stronger, wiser and more intentional.\n\nNot everything that changed us was easy, but some of the greatest lessons came through the moments we never planned.',
    interaction: 'seed',
    visual: {
      sky: ['#12160e', '#28321c'],
      glow: '#b6e36a',
      spark: '#d8f0a0',
      environment: 'Seeds, sunlight and natural renewal',
    },
  },
  {
    id: 6,
    number: '06',
    name: 'JUNE',
    headline: 'WE FELL. WE STOOD.',
    theme: 'Perseverance and inner strength.',
    narrative:
      'There were moments when life brought us to our knees.\n\nBut falling was never the conclusion.\n\nWe gathered our strength, found our courage and stood again.\n\nWe learned that being strong does not mean never falling. Sometimes strength is simply finding the courage to rise one more time.\n\nEvery difficult experience became another reason to appreciate how far we had come.',
    interaction: 'rise',
    visual: {
      sky: ['#101018', '#2c2438'],
      glow: '#ffb24d',
      spark: '#ffd9a0',
      environment: 'A dark landscape gradually illuminated by golden light',
    },
  },
  {
    id: 7,
    number: '07',
    name: 'JULY',
    headline: 'WE HOPED.',
    theme: 'Hope, possibilities and determination.',
    narrative:
      'Even when the road seemed longer than expected, we kept looking forward.\n\nWe held on to dreams, believed in possibilities and reminded ourselves that a difficult season does not mean a hopeless future.\n\nThere was always another reason to keep going.',
    interaction: 'horizon',
    visual: {
      sky: ['#1a1208', '#4a2c10'],
      glow: '#ffb347',
      spark: '#ffd9a0',
      environment: 'Expansive horizon and warm sunrise',
    },
  },
  {
    id: 8,
    number: '08',
    name: 'AUGUST',
    headline: 'WE RECEIVED GRACE.',
    theme: 'Grace, divine favour and unexpected blessings.',
    narrative:
      'Some blessings arrived when we least expected them.\n\nSome doors opened. Some burdens became lighter. Some moments reminded us that we were never without reasons to be grateful.\n\nWe recognised that not every beautiful thing in life could be explained by our own strength.\n\nSometimes, grace was the answer.',
    interaction: 'grace',
    visual: {
      sky: ['#14100a', '#3a2c14'],
      glow: '#ffe08a',
      spark: '#fff4cf',
      environment: 'Golden rays and peaceful spiritual illumination',
    },
  },
  {
    id: 9,
    number: '09',
    name: 'SEPTEMBER',
    headline: 'WE OVERCAME.',
    theme: 'Victory and overcoming.',
    narrative:
      'The things that once appeared impossible became reminders of how far we had travelled.\n\nWe survived difficult seasons, confronted challenges and discovered strength we never knew we possessed.\n\nWhat once seemed like the end became another chapter in our testimony.\n\nWe overcame.',
    interaction: 'gateway',
    visual: {
      sky: ['#16100a', '#402812'],
      glow: '#ffce5a',
      spark: '#ffe6a0',
      environment: 'Golden summit and triumphant horizon',
    },
  },
  {
    id: 10,
    number: '10',
    name: 'OCTOBER',
    headline: 'WE LEARNED.',
    theme: 'Wisdom, reflection and lessons.',
    narrative:
      'We learned that not everything lost was a loss, not every delay was a denial and not every closed door was the end of the road.\n\nWe learned to appreciate the journey, recognise our growth and understand life differently.\n\nSome lessons were difficult, but they helped us become wiser.',
    interaction: 'page',
    visual: {
      sky: ['#14100c', '#38261a'],
      glow: '#ffcb6b',
      spark: '#ffe6b0',
      environment: 'Refined editorial atmosphere and illuminated pages',
    },
  },
  {
    id: 11,
    number: '11',
    name: 'NOVEMBER',
    headline: 'WE GAVE THANKS.',
    theme: 'Appreciation, family, gratitude and thanksgiving.',
    narrative:
      'We remembered the people who stood beside us, the prayers that covered us, the sacrifices made quietly and the blessings we sometimes forgot to acknowledge.\n\nWe remembered the people who made the journey lighter.\n\nWe remembered the kindness that carried us through difficult moments.\n\nGratitude gave meaning to the journey.',
    interaction: 'candles',
    visual: {
      sky: ['#150f08', '#3a2410'],
      glow: '#ffb347',
      spark: '#ffd98a',
      environment: 'Warm candlelight and peaceful family-inspired spaces',
    },
  },
  {
    id: 12,
    number: '12',
    name: 'DECEMBER',
    headline: 'WE MADE IT!',
    theme: 'Completion, victory, gratitude and anticipation.',
    narrative:
      'And here we are.\n\nThrough every high and low, every unexpected turn, every closed door and every beautiful surprise, we have reached another ending and another beginning.\n\nWe may not have had a perfect year, but we have a year worth remembering.\n\nWe are still standing.\n\nStill believing.\n\nStill grateful.\n\nStill alive to witness another beginning.\n\nWE MADE IT.',
    interaction: 'door',
    visual: {
      sky: ['#1a1206', '#5a3a14'],
      glow: '#ffd36b',
      spark: '#ffe9b0',
      environment: 'The brightest, most celebratory environment',
    },
  },
] as const;

export const CHAPTER_COUNT = CHAPTERS.length;

export function getChapter(id: number): Chapter | undefined {
  return CHAPTERS.find((chapter) => chapter.id === id);
}

/** The approved opening narration shown on the cinematic introduction. */
export const INTRO_NARRATION = [
  'Before we welcome another year, let\'s take a moment to remember the one that brought us here.',
  'Twelve months. Different battles. Beautiful moments. Unexpected blessings. Lessons we never planned for.',
  'There were days we smiled, days we questioned, days we prayed and days we simply had to find the strength to continue.',
  'Yet somehow, through it all, we are still here.',
  'And that alone is worth celebrating.',
].join('\n\n');

/** Production URL used for sharing. */
export const EXPERIENCE_SHARE_URL =
  'https://kerifem-digital-ventures.vercel.app/new-year-2027';

/** Route path of the experience within the KERIFEM application. */
export const EXPERIENCE_ROUTE = '/new-year-2027';

/** The exact approved shared New Year prayer. Wording is fixed — do not edit. */
export const SHARED_PRAYER = {
  heading: 'A NEW YEAR. A NEW CHAPTER. A NEW BEGINNING.',
  body:
    'May 2027 bring divine renewal, good health, uncommon favour and answered prayers. May God bless us and our family beyond measure, in Jesus\u2019 name. Amen.',
};

/** The exact approved family dedication. Wording is fixed — do not edit. */
export const FAMILY_DEDICATION = {
  heading: 'TO MY WONDERFUL AUNTIES AND THEIR FAMILIES...',
  paragraphs: [
    'Thank you for being there.',
    'Thank you for every prayer, every sacrifice, every encouragement and every act of love.',
    'Thank you for the moments you showed up, the times you offered support and the ways you made difficult days easier.',
    'Some blessings cannot be measured in money or material things. Some gifts cannot be adequately expressed in words.',
    'Having you in my life is one of those blessings.',
    'As we step into 2027, I pray that the same love, kindness and support you have given will return to you in countless beautiful ways.',
    'May your homes experience peace, your families enjoy good health, your hearts find reasons to smile and your prayers receive beautiful answers.',
    'May God preserve you, strengthen you and bless everything that concerns you.',
    'You are appreciated more than words can express.',
  ],
  signoff: 'With love, gratitude and prayers. \u2764\ufe0f',
};

/** Final message shown after the dedication. */
export const FINAL_MESSAGE =
  'May we have more reasons to celebrate, more opportunities to grow and more beautiful memories to create together.';
