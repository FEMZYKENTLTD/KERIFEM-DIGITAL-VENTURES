# Graphics Gallery Asset Manifest

**Source of truth:** `lib/graphics-gallery.ts` — `GRAPHICS_GALLERY_ITEMS` (14 entries)
**Target directory:** `public/graphics/` (all 14 files present)
**Image optimization:** Next.js Image with `fill` + `sizes`; `formats: ['avif', 'webp']` in `next.config.mjs`; `remotePatterns: []` (local-only)

---

## Asset Inventory — All 14 Integrated Gallery Entries

| #   | ID                                  | Title                                   | Category     | Image Path                                          | W × H     | Ratio | Local File? | Source              |
| --- | ----------------------------------- | --------------------------------------- | ------------ | --------------------------------------------------- | --------- | ----- | ----------- | ------------------- |
| 1   | graphics-tech-that-gets-you         | Tech That Gets You                      | social       | `/graphics/tech-that-gets-you.png`                  | 1080×1350 | 0.80  | ✅ Yes      | Google Drive folder |
| 2   | graphics-design-1                   | Modern Square Design                    | branding     | `/graphics/design-1.png`                            | 1080×1080 | 1.00  | ✅ Yes      | Google Drive folder |
| 3   | graphics-design-image-1             | Creative Design Layout                  | social       | `/graphics/design-image-1.png`                      | 908×714   | 1.27  | ✅ Yes      | Google Drive folder |
| 4   | graphics-generative-ai-presentation | Generative AI for Business Presentation | presentation | `/graphics/generative-ai-business-presentation.png` | 1920×1080 | 1.78  | ✅ Yes      | Google Drive folder |
| 5   | graphics-black-gold-card            | Black and Gold Congratulations Card     | print        | `/graphics/black-gold-congratulations-card.png`     | 1748×1240 | 1.41  | ✅ Yes      | Google Drive folder |
| 6   | graphics-chinese-restaurant-flyer   | Chinese Restaurant Food Menu Flyer      | print        | `/graphics/chinese-restaurant-flyer.png`            | 1414×2000 | 0.71  | ✅ Yes      | Google Drive folder |
| 7   | graphics-corporate-marketing-flyer  | Corporate Business Marketing Flyer      | print        | `/graphics/corporate-marketing-flyer.png`           | 1414×2000 | 0.71  | ✅ Yes      | Google Drive folder |
| 8   | graphics-digital-marketing-post     | Digital Marketing Instagram Post        | social       | `/graphics/digital-marketing-instagram-post.png`    | 1080×1350 | 0.80  | ✅ Yes      | Google Drive folder |
| 9   | graphics-femzyk-poster              | FEMZYK Graphics Design Poster           | print        | `/graphics/femzyk-graphics-design-poster.png`       | 1080×1080 | 1.00  | ✅ Yes      | Google Drive folder |
| 10  | graphics-mobile-app-qr-flyer        | Mobile App QR Code Flyer                | print        | `/graphics/mobile-app-qr-flyer.png`                 | 1414×2000 | 0.71  | ✅ Yes      | Google Drive folder |
| 11  | graphics-participation-certificate  | Participation Certificate               | print        | `/graphics/participation-certificate.png`           | 2000×1414 | 1.41  | ✅ Yes      | Google Drive folder |
| 12  | graphics-podcast-thumbnail          | Tech Podcast YouTube Thumbnail          | social       | `/graphics/podcast-youtube-thumbnail.png`           | 1280×720  | 1.78  | ✅ Yes      | Google Drive folder |
| 13  | graphics-podcast-thumbnail-2        | Tech Podcast YouTube Thumbnail Variant  | social       | `/graphics/podcast-youtube-thumbnail-2.png`         | 1280×720  | 1.78  | ✅ Yes      | Google Drive folder |
| 14  | graphics-car-deals-post             | Car Deals Instagram Post                | social       | `/graphics/car-deals-instagram-post.png`            | 1080×1350 | 0.80  | ✅ Yes      | Google Drive folder |

**Total: 14 files discovered, 14 downloaded, 14 integrated, 0 excluded, 0 blocked.**

---

## Source URL Classification

| Source Type         | Count | Accessible                     | Direct Image? | Notes                                                       |
| ------------------- | ----- | ------------------------------ | ------------- | ----------------------------------------------------------- |
| Google Drive folder | 14    | ✅ (user-supplied attachments) | ✅ Yes        | All files downloaded from user-supplied Google Drive folder |

**Source folder:** https://drive.google.com/drive/folders/1JxhIk-KOGEh_tgQFxIojaexhsHGBiUFv

---

## Fallback Behavior for Missing Images

When an image file is missing from `public/graphics/`, Next.js Image will:

1. Not render a broken image icon (the `alt` text is shown instead)
2. Not cause layout shift (the `aspectRatio` + fixed frame size reserves space)
3. Show the accessible fallback: title overlay + alt text

---

## How to Integrate Additional Assets

1. **Place** new image files in `public/graphics/` with clean filenames
2. **Append** entries to `GRAPHICS_GALLERY_ITEMS` in `lib/graphics-gallery.ts` with correct `width`/`height`/`aspectRatio`
3. **No component changes required** — the gallery reads from the registry automatically

---

## Aspect Ratio Summary

| Ratio                  | Count | Categories                   |
| ---------------------- | ----- | ---------------------------- |
| 1:1 (square)           | 2     | branding (1), print (1)      |
| 4:5 (portrait, 0.80)   | 4     | social (4)                   |
| 5:4 (landscape, 1.41)  | 2     | print (2)                    |
| 7:10 (portrait, 0.71)  | 4     | print (4)                    |
| 16:9 (landscape, 1.78) | 3     | presentation (1), social (2) |

---

## Category Summary

| Category     | Count | Items                                                                                                                                    |
| ------------ | ----- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| branding     | 1     | Modern Square Design                                                                                                                     |
| print        | 6     | Congratulations Card, Chinese Restaurant Flyer, Corporate Marketing Flyer, FEMZYK Poster, Mobile App QR Flyer, Participation Certificate |
| presentation | 1     | Generative AI for Business Presentation                                                                                                  |
| social       | 6     | Tech That Gets You, Creative Design Layout, Digital Marketing Post, Podcast Thumbnail, Podcast Thumbnail 2, Car Deals Post               |
