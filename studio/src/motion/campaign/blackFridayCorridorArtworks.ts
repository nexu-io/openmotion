import gptHeroHd from "../model-hubs/gpt-image-2-6/hero.webp";
import seedanceHeroHd from "../model-hubs/seedance-2-5/hero.webp?no-inline";
import glassSculptureHd from "../scene-art/studio-glass-sculpture.avif";
import lightShadowProductHd from "../model-hubs/gpt-image-2-6/light-shadow-product.avif";
import retroPrintPosterHd from "../model-hubs/gpt-image-2-6/retro-print-poster.avif";
import surreal3dPosterHd from "../model-hubs/gpt-image-2-6/surreal-3d-poster.avif";

declare const __STUDIO_PREVIEW_BASE__: string;
declare const __MODEL_HUB_PREVIEW_HASHES__: Record<string, string>;
// Read the define once: Vite 8 (Oxc) inlines the whole hash table at every reference, and Rolldown
// does not drop the unused entries, so each direct lookup would embed another full copy.
const modelHubPreviewHashes: Record<string, string> = __MODEL_HUB_PREVIEW_HASHES__;

const hubPosterUrl = (hash: string | undefined): string =>
  hash ? `${__STUDIO_PREVIEW_BASE__}${hash}.webp` : "";

/**
 * Compact curated pool of 24 lightweight AVIF/WebP artworks sourced strictly from
 * the GPT Image 2.0 (`gpt-image-2-6`) and Seedance 2.5 (`seedance-2-5`) multimodal
 * hubs (bundled local hub covers + OpenMotion CDN showcase posters under
 * `releases.open-design.ai`). Bundled hub covers sit first so foreground rings
 * paint immediately while keeping `ExploreStudios` decoupled from `curatedCases.ts`.
 */
export const BLACK_FRIDAY_CORRIDOR_ARTWORKS: readonly string[] = [
  gptHeroHd,
  seedanceHeroHd,
  glassSculptureHd,
  hubPosterUrl(modelHubPreviewHashes["hub-sd-1.webp"]),
  lightShadowProductHd,
  hubPosterUrl(modelHubPreviewHashes["hub-sd-2.webp"]),
  surreal3dPosterHd,
  hubPosterUrl(modelHubPreviewHashes["hub-sd-3.webp"]),
  retroPrintPosterHd,
  hubPosterUrl(modelHubPreviewHashes["hub-sd-6.webp"]),
  hubPosterUrl(modelHubPreviewHashes["hub-gi-2.webp"]),
  hubPosterUrl(modelHubPreviewHashes["hub-sd-7.webp"]),
  hubPosterUrl(modelHubPreviewHashes["hub-gi-3.webp"]),
  hubPosterUrl(modelHubPreviewHashes["hub-sd-10.webp"]),
  hubPosterUrl(modelHubPreviewHashes["hub-gi-4.webp"]),
  hubPosterUrl(modelHubPreviewHashes["hub-sd-14.webp"]),
  hubPosterUrl(modelHubPreviewHashes["hub-gi-5.webp"]),
  hubPosterUrl(modelHubPreviewHashes["hub-sd-17.webp"]),
  hubPosterUrl(modelHubPreviewHashes["hub-gi-8.webp"]),
  hubPosterUrl(modelHubPreviewHashes["hub-sd-20.webp"]),
  hubPosterUrl(modelHubPreviewHashes["hub-gi-11.webp"]),
  hubPosterUrl(modelHubPreviewHashes["hub-sd-22.webp"]),
  hubPosterUrl(modelHubPreviewHashes["hub-gi-15.webp"]),
  hubPosterUrl(modelHubPreviewHashes["hub-sd-23.webp"]),
].filter(Boolean);
