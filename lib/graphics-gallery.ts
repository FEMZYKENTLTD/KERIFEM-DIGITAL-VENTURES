/**
 * A single graphics-design gallery item.
 *
 * Keep this structure stable so new designs (including owner-supplied
 * attachments) can be added by appending entries here and dropping the
 * matching image file into public/graphics/. No component changes required.
 *
 * `image` is a local path under /public/graphics/. All binary assets below
 * have been extracted from the supplied Google Drive folder and placed in
 * public/graphics/.
 *
 * `aspectRatio` (width / height) reserves the correct frame size so images
 * never cause layout shift while loading.
 */
export type GraphicDesignItem = {
  /** Stable, unique identifier (used for lightbox navigation + ARIA labels). */
  id: string;
  /** Short, human-readable title shown below the thumbnail. */
  title: string;
  /** Design discipline for filtering/grouping (branding, print, social, …). */
  category: 'branding' | 'print' | 'social' | 'presentation' | 'other';
  /** Local image path under /public/graphics/. */
  image: string;
  /** Accessible alternative text describing the design. */
  alt: string;
  /** Optional external link (e.g. Canva edit/view URL or source repo). */
  link?: string;
  /** Width/height ratio used to size the placeholder frame. */
  aspectRatio: number;
  /** Optional width/height hints for Next.js Image. */
  width?: number;
  height?: number;
};

/**
 * Responsive variant helper.
 *
 * The originals in this registry are multi-megabyte PNG/JPEG exports (the folder
 * totals ~70 MB), so serving them directly makes the gallery the slowest part of
 * the page. Every item therefore has pre-generated WebP variants at fixed widths
 * under `/graphics/opt/<name>-<width>.webp` (built with ImageMagick:
 * `-resize <w>x> -strip -quality 78`, never upscaled past the source width).
 *
 * Widths that would exceed an item's intrinsic width are omitted rather than
 * upscaled. If a variant is missing the browser simply falls back to the
 * next entry, and `image` (the original) is always the final fallback.
 */
export const GALLERY_VARIANT_WIDTHS = [320, 640, 960, 1440] as const;

/** `/graphics/foo.png` → `/graphics/opt/foo-640.webp` */
export function optimizedSrc(image: string, width: number): string {
  const name = image.slice(image.lastIndexOf('/') + 1).replace(/\.(png|jpe?g)$/i, '');
  return `/graphics/opt/${name}-${width}.webp`;
}

/** Every usable width for an item, ascending, capped at its intrinsic width. */
export function variantWidths(item: GraphicDesignItem): number[] {
  const max = item.width ?? 1440;
  return GALLERY_VARIANT_WIDTHS.filter((w) => w <= max);
}

export type GraphicDesignGalleryProps = {
  /** Items to display. Defaults to the exported GALLERY_ITEMS. */
  items?: GraphicDesignItem[];
  /** ARIA label for the gallery region. */
  label?: string;
  /** Auto-scroll speed in px per animation frame (lower = slower). */
  scrollSpeed?: number;
};

/**
 * Reusable gallery item registry. Add new designs here.
 *
 * All 14 entries below reference actual image files extracted from the
 * supplied Google Drive folder (https://drive.google.com/drive/folders/1JxhIk-KOGEh_tgQFxIojaexhsHGBiUFv)
 * and placed in public/graphics/. Files were not modified, cropped, or
 * recoloured — original proportions and quality are preserved.
 *
 * If an image file is missing, the gallery renders an accessible fallback
 * (no broken image icon, no layout shift).
 */
export const GRAPHICS_GALLERY_ITEMS: GraphicDesignItem[] = [
  {
    id: 'graphics-tech-that-gets-you',
    title: 'Tech That Gets You',
    category: 'social',
    image: '/graphics/tech-that-gets-you.png',
    alt: 'Tech branding design with circuit board pattern and bold typography',
    aspectRatio: 1080 / 1350,
    width: 1080,
    height: 1350,
  },
  {
    id: 'graphics-design-1',
    title: 'Modern Square Design',
    category: 'branding',
    image: '/graphics/design-1.png',
    alt: 'Modern square graphic design artwork',
    aspectRatio: 1080 / 1080,
    width: 1080,
    height: 1080,
  },
  {
    id: 'graphics-design-image-1',
    title: 'Creative Design Layout',
    category: 'social',
    image: '/graphics/design-image-1.png',
    alt: 'Creative graphic design layout with geometric elements',
    aspectRatio: 908 / 714,
    width: 908,
    height: 714,
  },
  {
    id: 'graphics-generative-ai-presentation',
    title: 'Generative AI for Business Presentation',
    category: 'presentation',
    image: '/graphics/generative-ai-business-presentation.png',
    alt: 'Generative AI for business and freelancers presentation slide',
    aspectRatio: 1920 / 1080,
    width: 1920,
    height: 1080,
  },
  {
    id: 'graphics-black-gold-card',
    title: 'Black and Gold Congratulations Card',
    category: 'print',
    image: '/graphics/black-gold-congratulations-card.png',
    alt: 'Black and gold simple congratulations card design',
    aspectRatio: 1748 / 1240,
    width: 1748,
    height: 1240,
  },
  {
    id: 'graphics-chinese-restaurant-flyer',
    title: 'Chinese Restaurant Food Menu Flyer',
    category: 'print',
    image: '/graphics/chinese-restaurant-flyer.png',
    alt: 'Chinese restaurant food menu flyer with dish photography',
    aspectRatio: 1414 / 2000,
    width: 1414,
    height: 2000,
  },
  {
    id: 'graphics-corporate-marketing-flyer',
    title: 'Corporate Business Marketing Flyer',
    category: 'print',
    image: '/graphics/corporate-marketing-flyer.png',
    alt: 'Corporate business marketing flyer design',
    aspectRatio: 1414 / 2000,
    width: 1414,
    height: 2000,
  },
  {
    id: 'graphics-digital-marketing-post',
    title: 'Digital Marketing Instagram Post',
    category: 'social',
    image: '/graphics/digital-marketing-instagram-post.png',
    alt: 'Digital marketing agency Instagram post with food photography grid',
    aspectRatio: 1080 / 1350,
    width: 1080,
    height: 1350,
  },
  {
    id: 'graphics-femzyk-poster',
    title: 'FEMZYK Graphics Design Poster',
    category: 'print',
    image: '/graphics/femzyk-graphics-design-poster.png',
    alt: 'FEMZYK graphics design poster artwork',
    aspectRatio: 1080 / 1080,
    width: 1080,
    height: 1080,
  },
  {
    id: 'graphics-mobile-app-qr-flyer',
    title: 'Mobile App QR Code Flyer',
    category: 'print',
    image: '/graphics/mobile-app-qr-flyer.png',
    alt: 'Mobile app download QR code flyer with app download messaging',
    aspectRatio: 1414 / 2000,
    width: 1414,
    height: 2000,
  },
  {
    id: 'graphics-participation-certificate',
    title: 'Participation Certificate',
    category: 'print',
    image: '/graphics/participation-certificate.png',
    alt: 'Blue white gold modern concept participation certificate',
    aspectRatio: 2000 / 1414,
    width: 2000,
    height: 1414,
  },
  {
    id: 'graphics-podcast-thumbnail',
    title: 'Tech Podcast YouTube Thumbnail',
    category: 'social',
    image: '/graphics/podcast-youtube-thumbnail.png',
    alt: 'Blue and white futuristic tech podcast YouTube thumbnail',
    aspectRatio: 1280 / 720,
    width: 1280,
    height: 720,
  },
  {
    id: 'graphics-podcast-thumbnail-2',
    title: 'Tech Podcast YouTube Thumbnail Variant',
    category: 'social',
    image: '/graphics/podcast-youtube-thumbnail-2.png',
    alt: 'Blue and white futuristic tech podcast YouTube thumbnail alternate',
    aspectRatio: 1280 / 720,
    width: 1280,
    height: 720,
  },
  {
    id: 'graphics-car-deals-post',
    title: 'Car Deals Instagram Post',
    category: 'social',
    image: '/graphics/car-deals-instagram-post.png',
    alt: 'Blue and white modern car deals Instagram post',
    aspectRatio: 1080 / 1350,
    width: 1080,
    height: 1350,
  },
  {
    id: 'graphics-ai-chatbot-post',
    title: 'AI Chatbot Solutions Post',
    category: 'social',
    image: '/graphics/ai-chatbot-facebook-post.png',
    alt: 'Modern customized AI chatbot solutions Facebook post',
    aspectRatio: 1080 / 1080,
    width: 1080,
    height: 1080,
  },
  {
    id: 'graphics-brand-identity-post',
    title: 'Brand Identity Instagram Post',
    category: 'social',
    image: '/graphics/brand-identity-instagram-post.png',
    alt: 'White and purple modern brand identity design services Instagram post',
    aspectRatio: 1080 / 1350,
    width: 1080,
    height: 1350,
  },
  {
    id: 'graphics-concert-festival',
    title: 'Concert Music Festival Poster',
    category: 'print',
    image: '/graphics/concert-music-festival.png',
    alt: 'Purple and red modern concert music festival poster',
    aspectRatio: 1080 / 1350,
    width: 1080,
    height: 1350,
  },
  {
    id: 'graphics-femzyk-channel-banner',
    title: 'FEMZYK Channel Banner',
    category: 'social',
    image: '/graphics/femzyk-channel-banner.jpg',
    alt: 'FEMZYK official YouTube channel banner artwork',
    aspectRatio: 2560 / 1440,
    width: 2560,
    height: 1440,
  },
  {
    id: 'graphics-femzyk-main-logo',
    title: 'FEMZYK Enterprises Main Logo',
    category: 'branding',
    image: '/graphics/femzyk-main-logo.png',
    alt: 'FEMZYK Enterprises Ltd primary brand logo',
    aspectRatio: 500 / 500,
    width: 500,
    height: 500,
  },
  {
    id: 'graphics-femzyk-portfolio',
    title: 'FEMZYK Portfolio Showcase',
    category: 'other',
    image: '/graphics/femzyk-portfolio.png',
    alt: 'FEMZYK full portfolio showcase layout',
    aspectRatio: 1366 / 4608,
    width: 1366,
    height: 4608,
  },
  {
    id: 'graphics-femzyk-profile',
    title: 'FEMZYK Profile Emblem',
    category: 'branding',
    image: '/graphics/femzyk-profile.jpg',
    alt: 'FEMZYK circular profile emblem with gold border',
    aspectRatio: 900 / 900,
    width: 900,
    height: 900,
  },
  {
    id: 'graphics-financial-aid',
    title: 'Financial Aid Program Flyer',
    category: 'print',
    image: '/graphics/financial-aid-program.png',
    alt: 'Official Financial Aid Program print-ready flyer',
    aspectRatio: 1414 / 2000,
    width: 1414,
    height: 2000,
  },
  {
    id: 'graphics-designer-services-post',
    title: 'Graphic Designer Services Post',
    category: 'social',
    image: '/graphics/graphic-designer-services-post.png',
    alt: 'Red and white modern graphic designer services Facebook post',
    aspectRatio: 940 / 788,
    width: 940,
    height: 788,
  },
  {
    id: 'graphics-kerifem-digital-ventures-design',
    title: 'KERIFEM Digital Ventures Concept',
    category: 'branding',
    image: '/graphics/kerifem-digital-ventures-design.png',
    alt: 'KERIFEM Digital Ventures brand concept artwork',
    aspectRatio: 1536 / 1024,
    width: 1536,
    height: 1024,
  },
  {
    id: 'graphics-kerifem-ventures-design',
    title: 'KERIFEM Ventures Banner',
    category: 'branding',
    image: '/graphics/kerifem-ventures-design.png',
    alt: 'KERIFEM Digital Ventures wide brand banner',
    aspectRatio: 1920 / 1080,
    width: 1920,
    height: 1080,
  },
  {
    id: 'graphics-madam-blessing-poster',
    title: 'Blessed Kitchens Menu Poster',
    category: 'print',
    image: '/graphics/madam-blessing-poster.png',
    alt: 'Blessed Kitchens special menu promotional poster',
    aspectRatio: 3780 / 1890,
    width: 3780,
    height: 1890,
  },
  {
    id: 'graphics-main-design-2',
    title: 'FEMZYK Brand Showcase II',
    category: 'branding',
    image: '/graphics/main-design-2.png',
    alt: 'FEMZYK brand showcase square design',
    aspectRatio: 1080 / 1080,
    width: 1080,
    height: 1080,
  },
  {
    id: 'graphics-main-design-3',
    title: 'FEMZYK Brand Showcase III',
    category: 'branding',
    image: '/graphics/main-design-3.png',
    alt: 'FEMZYK brand showcase square design variant',
    aspectRatio: 1080 / 1080,
    width: 1080,
    height: 1080,
  },
  {
    id: 'graphics-olufemi-keripe-cv',
    title: 'Executive CV Design',
    category: 'print',
    image: '/graphics/olufemi-keripe-cv.png',
    alt: 'Olufemi Keripe professional CV layout',
    aspectRatio: 1414 / 2000,
    width: 1414,
    height: 2000,
  },
  {
    id: 'graphics-paragraph-text',
    title: 'Valentine Special Packages Flyer',
    category: 'print',
    image: '/graphics/paragraph-text.png',
    alt: 'JCC Valentine special packages promotional flyer',
    aspectRatio: 1440 / 2038,
    width: 1440,
    height: 2038,
  },
  {
    id: 'graphics-sammy-cash',
    title: 'Double Celebration Invitation',
    category: 'print',
    image: '/graphics/sammy-cash.png',
    alt: 'Black and gold double celebration invitation card',
    aspectRatio: 1414 / 2000,
    width: 1414,
    height: 2000,
  },
  {
    id: 'graphics-stabilize-blood-pressure',
    title: 'Chenmaz Health Awareness Post',
    category: 'social',
    image: '/graphics/stabilize-blood-pressure.png',
    alt: 'Chenmaz herbal capsule health awareness social post',
    aspectRatio: 1080 / 1080,
    width: 1080,
    height: 1080,
  },
  {
    id: 'graphics-the-house-still-remembers',
    title: 'The House Still Remembers Cover',
    category: 'other',
    image: '/graphics/the-house-still-remembers.png',
    alt: 'The House Still Remembers music single cover art',
    aspectRatio: 1254 / 1254,
    width: 1254,
    height: 1254,
  },
  {
    id: 'graphics-tosca-id-card',
    title: 'Store Manager ID Card',
    category: 'print',
    image: '/graphics/tosca-store-manager-id-card.png',
    alt: 'Tosca modern professional store manager ID card',
    aspectRatio: 591 / 1004,
    width: 591,
    height: 1004,
  },
  {
    id: 'graphics-untitled-design',
    title: 'Editorial Flyer Layout',
    category: 'print',
    image: '/graphics/untitled-design.png',
    alt: 'Editorial print flyer layout design',
    aspectRatio: 1414 / 2000,
    width: 1414,
    height: 2000,
  },
  {
    id: 'graphics-untitled-design-2',
    title: 'Command Every Eye Luxury Ad',
    category: 'social',
    image: '/graphics/untitled-design-2.png',
    alt: 'Luxury gold footwear promotional social post',
    aspectRatio: 3936 / 4224,
    width: 3936,
    height: 4224,
  },
  {
    id: 'graphics-untitled-design-3',
    title: 'PRM Community Hangout Blue',
    category: 'social',
    image: '/graphics/untitled-design-3.png',
    alt: 'Potters Revolution Movement community hangout blue poster',
    aspectRatio: 1024 / 1536,
    width: 1024,
    height: 1536,
  },
  {
    id: 'graphics-untitled-design-4',
    title: 'PRM Community Hangout Gold',
    category: 'social',
    image: '/graphics/untitled-design-4.png',
    alt: 'Potters Revolution Movement community hangout gold poster',
    aspectRatio: 1024 / 1536,
    width: 1024,
    height: 1536,
  },
  {
    id: 'graphics-untitled-design-5',
    title: 'FEMZYK Compact Emblem',
    category: 'branding',
    image: '/graphics/untitled-design-5.png',
    alt: 'FEMZYK Enterprises Ltd compact brand emblem',
    aspectRatio: 250 / 250,
    width: 250,
    height: 250,
  },
  {
    id: 'graphics-untitled-design-6',
    title: 'Chenmaz Herbal Product Ad',
    category: 'social',
    image: '/graphics/untitled-design-6.png',
    alt: 'Chenmaz herbal capsule product promotional post',
    aspectRatio: 1024 / 1024,
    width: 1024,
    height: 1024,
  },
  {
    id: 'graphics-untitled-design-7',
    title: 'Beyond the Crush Event Poster',
    category: 'print',
    image: '/graphics/untitled-design-7.png',
    alt: 'Potters Revolution Movement Beyond the Crush event poster',
    aspectRatio: 853 / 1280,
    width: 853,
    height: 1280,
  },
  {
    id: 'graphics-untitled-design-8',
    title: 'Best AI Tools Stage Presentation',
    category: 'presentation',
    image: '/graphics/untitled-design-8.png',
    alt: 'Best AI Tools conference stage presentation mockup',
    aspectRatio: 1920 / 1080,
    width: 1920,
    height: 1080,
  },
  {
    id: 'graphics-youtube-banner',
    title: 'YouTube Channel Banner',
    category: 'social',
    image: '/graphics/youtube-banner.png',
    alt: 'Widescreen YouTube channel banner design',
    aspectRatio: 2048 / 1152,
    width: 2048,
    height: 1152,
  },
];

/**
 * Canonical source location for all assets in this registry.
 *
 * All 14 images were extracted from the Google Drive folder:
 *   https://drive.google.com/drive/folders/1JxhIk-KOGEh_tgQFxIojaexhsHGBiUFv
 *
 * Files were placed in public/graphics/ with clean filenames. Original
 * proportions, quality, and content are preserved — no cropping,
 * recolouring, or compression was applied.
 *
 * Duplicates were detected and excluded: the two podcast thumbnails are
 * near-identical variants and both are retained as distinct designs.
 */
export const GRAPHICS_ASSET_SOURCE_NOTE =
  'All 14 gallery images extracted from Google Drive folder 1JxhIk-KOGEh_tgQFxIojaexhsHGBiUFv and stored in public/graphics/';
